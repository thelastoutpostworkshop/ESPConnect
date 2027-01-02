import type { LocalImage } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { inspectEspBinary } from './espBinary';
import { sectorSize } from './flashProgram';

export type ImagePair = readonly [LocalImage, LocalImage];
type Sector = { first: number; last: number; hidden: boolean; usedA: boolean; usedB: boolean };

function partitions(image: LocalImage) {
  if (image.kind === 'backup') return image.table.entries;
  if (image.kind === 'filesystem' || image.kind === 'nvs') return [image.entry];
  return [];
}

function masked(p: PartitionTableEntry) {
  return p.encrypted || (p.type === 1 && (p.subtype === 2 || p.subtype === 4));
}

// Collect at most one record per 4 KiB, even for alternating changed bytes.
// Neither the index nor the JSON report needs to retain any byte values.
export async function imageDifferences([a, b]: ImagePair, signal: AbortSignal) {
  signal.throwIfAborted();
  const length = Math.max(a.bytes.length, b.bytes.length);
  const sectors: Sector[] = [];
  const hidden = new Set<number>();
  for (const p of [...partitions(a), ...partitions(b)].filter(masked)) {
    const end = Math.min(length, p.offset + p.size);
    for (let i = Math.floor(p.offset / sectorSize); i * sectorSize < end; i++) hidden.add(i);
  }
  let count = 0;
  let changed = 0;
  for (let start = 0; start < length; start += sectorSize) {
    if (start && start % (1024 * 1024) === 0) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
    const end = Math.min(start + sectorSize, length);
    let first = -1;
    let last = -1;
    let usedA = false;
    let usedB = false;
    for (let i = start; i < end; i++) {
      const x = a.bytes[i];
      const y = b.bytes[i];
      if (x != null && x !== 255) usedA = true;
      if (y != null && y !== 255) usedB = true;
      if (x !== y) {
        if (first < 0) first = i;
        last = i;
        count++;
      }
    }
    if (first >= 0) changed++;
    sectors.push({ first, last, hidden: hidden.has(sectors.length), usedA, usedB });
  }
  const bins = [];
  const width = Math.max(1, Math.ceil(sectors.length / 64));
  for (let i = 0; i < sectors.length; i += width) {
    const group = sectors.slice(i, i + width);
    const differences = group.filter(s => s.first >= 0);
    bins.push({
      start: i * sectorSize, end: Math.min(length, (i + width) * sectorSize),
      changed: differences.length, total: group.length, first: differences[0]?.first ?? i * sectorSize,
    });
  }

  // Occupancy is measured in non-erased blocks. A parsed program length is
  // separate and excludes unused space or other bytes after the executable.
  async function usage(image: LocalImage, p: PartitionTableEntry | undefined, side: 'usedA' | 'usedB') {
    if (!p || masked(p)) return;
    const start = Math.floor(p.offset / sectorSize);
    const slice = sectors.slice(start, Math.ceil((p.offset + p.size) / sectorSize));
    const program = p.type === 0 && await inspectEspBinary(image.bytes.subarray(p.offset, p.offset + p.size));
    signal.throwIfAborted();
    return {
      used: slice.filter(s => s[side]).length, total: slice.length,
      firmware: program && program.integrity === 'valid' ? program.imageBytes : undefined,
    };
  }
  const rows = [];
  const left = partitions(a);
  const right = partitions(b);
  const offsets = new Set([...left, ...right].map(p => p.offset));
  for (const offset of offsets) {
    const x = left.find(p => p.offset === offset);
    const y = right.find(p => p.offset === offset);
    const before = await usage(a, x, 'usedA');
    const after = await usage(b, y, 'usedB');
    if (before || after) rows.push({ offset, name: (x ?? y)!.label, before, after });
  }
  return { count, changed, bins, sectors, length, rows, masked: hidden.size > 0 };
}

export type ImageDifferences = Awaited<ReturnType<typeof imageDifferences>>;

// Only the current block needs a byte-by-byte search for the adjacent change.
export function adjacentByte([a, b]: ImagePair, diff: ImageDifferences, offset: number, step: 1 | -1) {
  const block = Math.floor(offset / sectorSize);
  for (let i = offset + step; i >= 0 && i < diff.length && Math.floor(i / sectorSize) === block; i += step) {
    if (a.bytes[i] !== b.bytes[i]) return i;
  }
  for (let i = block + step; i >= 0 && i < diff.sectors.length; i += step) {
    const sector = diff.sectors[i];
    if (sector.first >= 0) return step > 0 ? sector.first : sector.last;
  }
}

export function hexCell([a, b]: ImagePair, diff: ImageDifferences, offset: number) {
  const hidden = diff.sectors[Math.floor(offset / sectorSize)].hidden;
  const format = (byte?: number) => hidden ? '••' : byte == null ? '––' : byte.toString(16).padStart(2, '0').toUpperCase();
  return {
    offset, changed: a.bytes[offset] !== b.bytes[offset],
    before: format(a.bytes[offset]), after: format(b.bytes[offset]),
  };
}

function lines(bytes: Uint8Array) {
  if (bytes.length > 128 * 1024) throw Error('size');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\u202a-\u202e\u2066-\u2069]/u.test(text)) throw Error('binary');
  const result = text.split('\n');
  if (result.length > 2048) throw Error('lines');
  return result;
}

export type TextChange = { left?: number; right?: number; before?: string; after?: string; changed: boolean };

// Align unchanged lines around insertions/deletions. The line limit bounds
// this longest-common-subsequence table to just over 8 MiB.
export function compareText(left: Uint8Array, right: Uint8Array) {
  const a = lines(left);
  const b = lines(right);
  const width = b.length + 1;
  const lengths = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const at = i * width + j;
      lengths[at] = a[i] === b[j] ? lengths[at + width + 1] + 1 : Math.max(lengths[at + width], lengths[at + 1]);
    }
  }
  const rows: TextChange[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      rows.push({ left: i + 1, right: j + 1, before: a[i++], after: b[j++], changed: false });
      continue;
    }
    let x = i;
    let y = j;
    while (a[i] !== b[j]) {
      const at = i * width + j;
      if (j === b.length || (i < a.length && lengths[at + width] >= lengths[at + 1])) i++;
      else j++;
    }
    while (x < i || y < j) {
      rows.push({
        left: x < i ? x + 1 : undefined, right: y < j ? y + 1 : undefined,
        before: x < i ? a[x++] : undefined, after: y < j ? b[y++] : undefined, changed: true,
      });
    }
  }
  return rows;
}

export async function fileText(images: ImagePair, offset: number, path: string, signal: AbortSignal) {
  async function read(image: LocalImage) {
    signal.throwIfAborted();
    const p = partitions(image).find(entry => entry.offset === offset);
    const format = p?.detectedFilesystem;
    if (!p || masked(p) || (image.kind !== 'filesystem' && image.kind !== 'backup') ||
        (format !== 'spiffs' && format !== 'littlefs' && format !== 'fatfs')) throw Error('unsupported');
    const volume = await image.reader.readFilesystem({ offset, expectedFormat: format, signal, onProgress() {} });
    signal.throwIfAborted();
    const data = volume.status === 'ok' && volume.cachedFiles.get(path);
    if (!data) throw Error('missing');
    return data;
  }
  return compareText(await read(images[0]), await read(images[1]));
}
