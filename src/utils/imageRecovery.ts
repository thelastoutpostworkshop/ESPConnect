import type { LocalImage } from '../services/deviceBackend';
import { APP_DESCRIPTOR_LENGTH } from '../constants/app';
import { appDescriptor, espHeader, inspect8266, inspectEspBinary } from './espBinary';
import { sectorSize } from './flashProgram';

const maxBytes = 64 * 1024 * 1024;
const volumeLimit = 16 * 1024 * 1024;
const maxProbes = 128;
const littlefs = new TextEncoder().encode('littlefs');
type DataKind = 'table' | 'nvs' | 'littlefs' | 'spiffs' | 'fatfs';
type Candidate = { offset: number; length: number; kind: DataKind | 'binary'; wearLevelled?: boolean; uncertainStart?: boolean };
export interface RecoveryRegion {
  offset: number;
  length: number;
  kind: DataKind | 'bootloader' | 'application' | 'generic';
  verified: boolean;
  target?: string;
  digest?: boolean;
}

export interface RecoveryScan {
  regions: RecoveryRegion[];
  limited: boolean;
}

// Read the inline superblock length from the first commit. Other metadata
// can appear between the name and the geometry. This is only a size hint.
export function littlefsSize(data: DataView, start: number) {
  let tag = ~data.getUint32(start + 4);
  if (tag !== 0x0ff00008) return;
  for (let at = start + 16; at + 4 <= start + sectorSize;) {
    tag ^= data.getUint32(at);
    if (tag <= 0 || (tag >>> 20) >= 0x500) return;
    const size = tag & 1023;
    if (tag === 0x20100018 && at + 28 <= start + sectorSize && data.getUint32(at + 8, true) === sectorSize) {
      return data.getUint32(at + 12, true) * sectorSize;
    }
    at += 4 + (size === 1023 ? 0 : size);
  }
}

// SPIFFS can use constant magic or a descending block count. Never start
// another volume at every block of the same run.
function spiffsSize(view: DataView, start: number) {
  for (const page of [256, 512, 1024]) {
    const magic = (0x20140529 ^ page) & 0xffff;
    const code = (n: number) => magic ^ view.getUint16(start + n * sectorSize + page - 4, true);
    const blocks = code(0);
    if (start && code(-1) === (blocks ? blocks + 1 : 0)) continue;
    if (blocks >= 3 && blocks <= volumeLimit / sectorSize && code(1) === blocks - 1) return blocks * sectorSize;
    if (!blocks && !code(1)) {
      let count = 2;
      while (start + (count + 1) * sectorSize <= view.byteLength && !code(count)) count++;
      if (count >= 3) return count * sectorSize;
    }
  }
}

function* candidates(bytes: Uint8Array): Generator<Candidate> {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = (at: number) => data.getUint16(at, true);
  const u32 = (at: number) => data.getUint32(at, true);
  const nvs = (at: number) => at >= 0 && at + sectorSize <= bytes.length &&
    [0xfffffffe, 0xfffffffc, 0xfffffff8].includes(u32(at)) && [0xff, 0xfe].includes(bytes[at + 8]);
  const superblock = (at: number) => at >= 0 && littlefs.every((byte, i) => bytes[at + 8 + i] === byte);
  for (let at = 0; at + 32 <= bytes.length; at += sectorSize) {
    if (bytes[at] === 0xe9 || bytes[at] === 0xea) {
      const entry = u32(at + 4);
      const esp8266 = bytes[at] === 0xea ? bytes[at + 1] === 4
        : bytes[at + 1] >= 1 && bytes[at + 1] <= 16 && entry >= 0x40000000 && entry < 0x40400000;
      if (esp8266 || espHeader(bytes.subarray(at))) yield { kind: 'binary', offset: at, length: 0 };
    }
    if (u16(at) === 0x50aa) yield { kind: 'table', offset: at, length: 3072 };
    if (at + sectorSize > bytes.length) break;
    if (nvs(at) && !nvs(at - sectorSize)) {
      // Without a table we cannot assign adjacent erased pages to NVS.
      let end = at + sectorSize;
      while (nvs(end)) end += sectorSize;
      yield { kind: 'nvs', offset: at, length: end - at };
    }
    if (superblock(at) && !superblock(at - sectorSize)) {
      // A lone surviving copy could be the second block. The reader can
      // mount it, but exporting from there could include unrelated tail data.
      const pair = at + 2 * sectorSize <= bytes.length && superblock(at + sectorSize);
      const length = littlefsSize(data, at) ?? (pair ? littlefsSize(data, at + sectorSize) : undefined);
      if (length) yield { kind: 'littlefs', offset: at, length, uncertainStart: !pair };
    }
    if (at + 2 * sectorSize <= bytes.length) {
      const length = spiffsSize(data, at);
      if (length) yield { kind: 'spiffs', offset: at, length };
    }
    if ([0xe8, 0xe9, 0xeb].includes(bytes[at]) && u16(at + 510) === 0xaa55 &&
        [512, 1024, 2048, 4096].includes(u16(at + 11))) {
      const length = u16(at + 11) * (u16(at + 19) || u32(at + 32));
      if (length && length % sectorSize === 0) yield { kind: 'fatfs', offset: at, length };
    }
    // A rotated ESP-IDF FAT partition can have a stale boot sector in the
    // spare block. The physical extent comes from the final WL config.
    if (u32(at + 8) === sectorSize && u32(at + 12) === sectorSize && u32(at + 20) === 16 && u32(at + 24) === 2) {
      const length = u32(at + 4);
      const offset = at + sectorSize - length;
      if (length >= 5 * sectorSize && offset >= 0 && offset % sectorSize === 0) {
        yield { kind: 'fatfs', offset, length, wearLevelled: true };
      }
    }
  }
}

export async function scanRecovery(
  bytes: Uint8Array, openImage: (file: File) => Promise<LocalImage>, signal: AbortSignal,
  progress?: (value: number) => void,
): Promise<RecoveryScan> {
  signal.throwIfAborted();
  if (bytes.length > maxBytes) throw RangeError('Image too large');
  const probes: Candidate[] = [];
  const result: RecoveryScan = { regions: [], limited: false };
  for (const candidate of candidates(bytes)) {
    if (probes.length >= maxProbes) {
      result.limited = true;
      break;
    }
    probes.push(candidate);
  }
  probes.sort((a, b) => a.offset - b.offset || b.length - a.length);
  // Bound nested, overlapping or forged extents independently of file size.
  let budget = 2 * maxBytes;
  let lastYield = -Infinity;
  for (const [index, probe] of probes.entries()) {
    if (budget <= 0) {
      result.limited = true;
      break;
    }
    progress?.(100 * index / probes.length);
    if (performance.now() - lastYield > 16) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
    signal.throwIfAborted();
    const { offset, length, kind } = probe;
    if (kind === 'binary') {
      const source = bytes.subarray(offset, offset + budget);
      const binary = await inspectEspBinary(source) ?? inspect8266(source.subarray(0, volumeLimit));
      signal.throwIfAborted();
      // ESP8266 checksums are accumulated while parsing, even on malformed input.
      budget -= binary?.imageBytes ?? Math.min(volumeLimit, source.length);
      if (binary) {
        result.regions.push({
          offset, length: binary.imageBytes, kind: binary.role, target: binary.target,
          digest: binary.sha256 === 'valid', verified: binary.integrity === 'valid',
        });
      } else {
        // If the image ends inside a segment, show only the identified
        // header and descriptor. Never guess a program's end or export it.
        const header = espHeader(source);
        if (header && appDescriptor(source.subarray(32))) result.regions.push({
          offset, length: 32 + APP_DESCRIPTOR_LENGTH, kind: 'application', target: header.target, verified: false,
        });
      }
      continue;
    }
    if (kind === 'fatfs' && !probe.wearLevelled &&
        probes.some(p => p.wearLevelled && p.offset <= offset && offset < p.offset + p.length)) continue;
    if (length > volumeLimit || length > budget) {
      result.limited = true;
      continue;
    }
    const available = Math.min(length, bytes.length - offset);
    let verified = false;
    if (available === length && !probe.uncertainStart) {
      budget -= length;
      try {
        // Run the same structural, CRC and filesystem tree checks used on
        // standalone files. A matching signature alone never enables export.
        const image = await openImage(new File([new Uint8Array(bytes.subarray(offset, offset + length))], 'region.bin'));
        verified = kind === 'table' || kind === 'nvs'
          ? image.kind === kind
          : image.kind === 'filesystem' && image.format === kind;
      } catch {
        // A corrupt candidate is independent of later regions.
      }
      signal.throwIfAborted();
    }
    result.regions.push({ offset, length: available, kind, verified });
  }
  progress?.(100);
  return result;
}
