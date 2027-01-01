import { backupOta, csvLayout, parseTable, otaSectors } from './offlineParts';
import { readTable, type Partition } from '../../ESPStub/client/src/partitions';
import { defaultPartitionOffsets, tableLength } from '../../ESPStub/client/src/discovery';
import { appDescriptor, espHeader, inspect8266, inspectEspBinary } from '../src/utils/espBinary';
import { imageBootOffset } from '../src/utils/espImageTargets';
import { standaloneVolume } from './espstubVolume';
import { parseNvs } from '../../ESPStub/client/src/nvs';
import { isReadableNvsPartition } from '../../ESPStub/client/src/nvs-layout';
import { isReadableFilesystemPartition } from '../../ESPStub/client/src/fs-layout';
import { readFilesystem, inspectFilesystem } from '../../ESPStub/client/src/filesystem';
import { blockSize } from '../../ESPStub/client/src/fs-types';
import { createAppPartition, applyAppHeader } from '../src/utils/applications';
import type { LocalImage, InspectionReader } from '../src/services/deviceBackend';
import { filesystemView, filesystemEditor } from './espstubFilesystem';
import { nvsDetails } from './espstubNvs';

function tableIn(bytes: Uint8Array) {
  let invalid = false;
  let partial: { status: 'ok'; entries: Partition[]; checksum: 'valid' | 'absent'; tableOffset: number } | undefined;
  for (const tableOffset of defaultPartitionOffsets) {
    if (bytes[tableOffset] !== 0xaa || bytes[tableOffset + 1] !== 0x50) continue;
    try {
      const { entries, checksum } = readTable(bytes.subarray(tableOffset, tableOffset + tableLength), 64 * 1024 * 1024);
      if (entries.every(entry => entry.offset >= tableOffset + blockSize)) {
        const table = { status: 'ok' as const, entries, tableOffset, checksum };
        if (entries.every(p => p.offset + p.size <= bytes.length)) return table;
        partial ??= table;
      }
    } catch {
      // A marker inside a file is not evidence of a valid partition table.
    }
    invalid = true;
  }
  if (partial) return partial;
  if (invalid) return 'invalid' as const;
}

function bootHeader(bytes: Uint8Array) {
  for (const offset of [0, 0x1000, 0x2000]) {
    const header = espHeader(bytes.subarray(offset));
    if (header && (imageBootOffset(header.id) ?? offset) === offset) return { ...header, offset };
  }
}

export async function openImage(file: File): Promise<LocalImage> {
  if (file.size > 64 * 1024 * 1024) throw RangeError('Image too large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const base = { name: file.name, flashBytes: bytes.length, bytes };
  if (/\.csv$/i.test(file.name)) {
    if (bytes.length > 128 * 1024) throw Error('table');
    return { ...base, kind: 'table', entries: csvLayout(new TextDecoder().decode(bytes)) };
  }
  const binary = await inspectEspBinary(bytes) ?? inspect8266(bytes);
  // Table magic in application code is data. A bootloader at zero, on the
  // other hand, may be followed by a partition table and a complete flash dump.
  if (binary && (binary.imageBytes === bytes.length || binary.role === 'application')) {
    return { ...base, kind: 'executable', binary };
  }
  const table = tableIn(bytes);
  if (!table || table === 'invalid') {
    if (!table && binary) return { ...base, kind: 'executable', binary };
    const entries = parseTable(bytes);
    if (entries?.length) return { ...base, kind: 'table', entries };
    if (bytes.length === 8192) {
      const records = otaSectors(bytes);
      if (records.some(record => record.checksum === 'valid') ||
          (/^(boot_app0|otadata)\.bin$/i.test(file.name) && records.every(r => r.checksum === 'erased'))) {
        return { ...base, kind: 'ota', records };
      }
    }
    if (bytes.length && !(bytes.length % 4096) && bytes.length <= 16 * 1024 * 1024 && bytes.some(b => b !== 255)) {
      const parsed = parseNvs(bytes, { includeValues: true });
      if (parsed.status === 'ok' || parsed.status === 'empty') {
        const entry = { label: 'NVS', kind: 'NVS', type: 1, subtype: 2, offset: 0, size: bytes.length, encrypted: false };
        return { ...base, kind: 'nvs', entry, reader: createReader(bytes, [entry], -blockSize),
          nvsKeys: parsed.entries.map(({ namespace, key, type, value }) => ({ namespace, key, type, value })) };
      }
    }
    // A FAT boot sector can also begin with 0xE9. Try the complete filesystem
    // parser before reporting an incomplete program.
    const entry = await standaloneVolume(bytes);
    const format = entry?.detectedFilesystem;
    if (entry && (format === 'littlefs' || format === 'fatfs' || format === 'spiffs')) {
      const reader = createReader(bytes, [{ ...entry, encrypted: false, kind: entry.label }], 0);
      return { ...base, kind: 'filesystem', entry, reader, format };
    }
    if (table === 'invalid') throw Error('Invalid partition table');
    throw Error(bytes[0] === 0xe9 ? 'incomplete' : 'unknown');
  }
  const { entries, tableOffset } = table;
  const boot = bootHeader(bytes);
  for (const p of entries) {
    if (!isReadableFilesystemPartition(p, tableOffset, bytes.length)) continue;
    const contents = bytes.subarray(p.offset, p.offset + p.size);
    const volume = await inspectFilesystem(contents);
    p.detectedFilesystem = volume.status === 'erased-prefix' && contents.every(b => b === 255)
      ? 'erased' : volume.format;
    p.diskVersion = volume.version;
    p.fatBits = volume.fatBits;
  }
  return {
    ...base, kind: 'backup', table, partial: entries.some(p => p.offset + p.size > bytes.length),
    records: backupOta(entries, tableOffset, bytes).records,
    reader: createReader(bytes, entries, tableOffset, boot?.id),
    readNvsKeys(offset) {
      const entry = entries.find(p => p.offset === offset);
      if (!entry || !isReadableNvsPartition(entry, tableOffset, bytes.length)) return;
      const nvs = parseNvs(bytes.subarray(offset, offset + entry.size), { includeValues: true });
      if (nvs.status === 'ok' || nvs.status === 'empty') return nvs.entries;
    },
    boot: boot && { offset: boot.offset, entry: boot.entry, target: boot.target ?? ('ID ' + boot.id), segments: boot.count },
  };
}

function createReader(bytes: Uint8Array, entries: Partition[], tableOffset: number, bootId?: number): InspectionReader {
  const partial = entries.some(p => p.offset + p.size > bytes.length);
  const data = ({ offset, size }: Partition) => bytes.subarray(offset, offset + size);
  const find = (offset: number) => entries.find(p => p.offset === offset);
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
      const apps = entries.filter(p => p.type === 0 && p.offset + p.size <= bytes.length).map(p => {
        const app = createAppPartition(p);
        if (p.encrypted || p.size < 176) return app;
        const image = data(p);
        const header = espHeader(image);
        if (!header || (bootId !== undefined && header.id !== bootId)) {
          app.erasedPrefix = image.subarray(0, 176).every(b => b === 255);
          return app;
        }
        const length = new DataView(image.buffer, image.byteOffset, 32).getUint32(28, true);
        if (length < 0x1000000 && length <= p.size - 32 && length % 4 === 0) {
          applyAppHeader(app, image, appDescriptor(image.subarray(32, 32 + length)));
        }
        return app;
      });
      return { apps, ota: backupOta(entries, tableOffset, bytes).ota };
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
      // Work on an independent partition copy. The original image always stays pristine.
      if (partial || p.readOnly) return { status: 'ok', ...view };
      const editor = filesystemEditor(expectedFormat, offset, image.slice(), view, unavailable);
      return { status: 'ok', ...view, editor };
    },
  };
  return reader;
}
