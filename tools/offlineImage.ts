import { readTable, type Partition } from '../../ESPStub/client/src/partitions';
import { defaultPartitionOffsets, tableLength } from '../../ESPStub/client/src/discovery';
import { decodeApplication, prefixLength } from '../../ESPStub/client/src/applications';
import { targets } from '../../ESPStub/client/src/security';
import { parseNvs } from '../../ESPStub/client/src/nvs';
import { isReadableNvsPartition } from '../../ESPStub/client/src/nvs-layout';
import { isReadableFilesystemPartition } from '../../ESPStub/client/src/fs-layout';
import { readFilesystem, inspectFilesystem } from '../../ESPStub/client/src/filesystem';
import { blockSize } from '../../ESPStub/client/src/fs-types';
import { createAppPartition, applyAppHeader } from '../src/utils/applications';
import type { OfflineImage, InspectionReader } from '../src/services/deviceBackend';
import { filesystemView, filesystemEditor } from './espstubFilesystem';
import { nvsDetails } from './espstubNvs';

function tableIn(bytes: Uint8Array) {
  for (const tableOffset of defaultPartitionOffsets) {
    if (bytes[tableOffset] !== 0xaa || bytes[tableOffset + 1] !== 0x50) continue;
    const { entries, checksum } = readTable(bytes.subarray(tableOffset, tableOffset + tableLength), bytes.length);
    if (entries.some(entry => entry.offset < tableOffset + blockSize)) throw Error('Reserved region overlap');
    return { status: 'ok' as const, entries, tableOffset, checksum };
  }
  throw Error('No ESP-IDF partition table');
}

function header(bytes: Uint8Array, offset: number) {
  if (bytes[offset] !== 0xe9 || bytes[offset + 1] < 1 || bytes[offset + 1] > 16) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 24);
  const id = view.getUint16(12, true);
  const target = Object.values(targets).find(t => t.id === id && t.id !== 0x8266);
  return { offset, id, target, segments: bytes[offset + 1], entry: view.getUint32(4, true) };
}

export async function openImage(file: File): Promise<OfflineImage> {
  if (file.size > 64 * 1024 * 1024) throw RangeError('Image too large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const table = tableIn(bytes);
  const { entries, tableOffset } = table;
  const boot = header(bytes, 0) ?? header(bytes, 0x1000);
  const data = ({ offset, size }: Partition) => bytes.subarray(offset, offset + size);
  const find = (offset: number) => entries.find(p => p.offset === offset);
  for (const p of entries) {
    if (!isReadableFilesystemPartition(p, tableOffset, bytes.length)) continue;
    const volume = await inspectFilesystem(data(p));
    p.detectedFilesystem = volume.status === 'erased-prefix' && data(p).every(b => b === 255)
      ? 'erased' : volume.format;
    p.diskVersion = volume.version;
    p.fatBits = volume.fatBits;
  }
  const unavailable = async (): Promise<never> => { throw Error('Unavailable offline'); };
  const reader: InspectionReader = {
    programmer: null, diagnostics: null, flashReadLimit: bytes.length,
    monitor: unavailable, flashMd5: unavailable, filesystemCreator: unavailable, checkErased: unavailable,
    async close() {},
    async readFlash(request) {
      request.signal.throwIfAborted();
      if (request.mode === 'entire') return [bytes.slice()];
      return request.ranges.map(({ offset, length }, rangeIndex) => {
        if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 ||
            length <= 0 || offset + length > bytes.length) throw RangeError('Invalid range');
        request.onProgress({ rangeIndex, bytesRead: length, totalBytes: length });
        return bytes.slice(offset, offset + length);
      });
    },
    async readApplications() {
      const apps = entries.filter(p => p.type === 0).map(p => {
        const app = createAppPartition(p);
        if (p.encrypted || p.size < prefixLength) return app;
        const prefix = data(p).subarray(0, prefixLength);
        const chip = boot?.target ?? header(prefix, 0)?.target;
        if (!chip) {
          app.erasedPrefix = prefix.every(b => b === 255);
          return app;
        }
        const desc = decodeApplication(prefix, p.size, chip.id);
        if (desc.status === 'erased-prefix') app.erasedPrefix = true;
        if (desc.status === 'identified' || desc.status === 'no-descriptor' || desc.status === 'invalid-descriptor') {
          applyAppHeader(app, prefix, desc.status === 'identified' ? desc : null);
        }
        return app;
      });
      return { apps, ota: { status: entries.some(p => p.type === 1 && p.subtype === 0) ? 'unavailable' : 'absent' } };
    },
    canReadNvs(offset) {
      const p = find(offset);
      return !!p && isReadableNvsPartition(p, tableOffset, bytes.length);
    },
    async readNvs(offset) {
      const p = find(offset);
      if (!p || !reader.canReadNvs(offset)) return { status: 'unavailable' };
      return nvsDetails({ offset, size: p.size, ...parseNvs(data(p), { includeLayout: true, includeValues: true }) });
    },
    canReadFilesystem(offset, format) { return find(offset)?.detectedFilesystem === format; },
    async readFilesystem({ offset, expectedFormat, signal, onProgress }) {
      signal.throwIfAborted();
      const p = find(offset);
      if (!p || !reader.canReadFilesystem(offset, expectedFormat)) return { status: 'unavailable' };
      const image = data(p);
      const volume = await readFilesystem(image.length, async block =>
        image.subarray(block * blockSize, (block + 1) * blockSize), [], expectedFormat, true);
      signal.throwIfAborted();
      if (volume.status !== 'ok' && volume.status !== 'empty') return { status: 'corrupt' };
      onProgress(p.size, p.size);
      const view = filesystemView(volume, p.size);
      // Work on an independent partition copy. The full backup always stays pristine.
      const editor = filesystemEditor(expectedFormat, offset, image.slice(), view, unavailable);
      return { status: 'ok', ...view, editor };
    },
  };
  return {
    name: file.name, flashBytes: bytes.length, table, reader,
    boot: boot && { ...boot, target: boot.target?.name ?? ('ID ' + boot.id) },
  };
}
