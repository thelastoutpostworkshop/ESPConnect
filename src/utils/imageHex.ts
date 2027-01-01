import { fitsFlash, flashNumber } from './flashProgram';

export type ImageRegion = { offset: number; size: number; label: string };
export const hexPageBytes = 256;
const sectorBytes = 4096;
const scanChunk = 512 * 1024;

// Cooperate with navigation and cancellation even on a large repetitive dump.
async function yieldScan(signal: AbortSignal) {
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  signal.throwIfAborted();
}

export function hexRange(start: string, size: string, available: number) {
  const offset = flashNumber(start);
  const length = flashNumber(size);
  if (fitsFlash(offset, length, available)) return { offset, length };
}

export function imageRegions(regions: readonly ImageRegion[], available: number) {
  return regions.flatMap(region => {
    const { offset, size } = region;
    if (!Number.isSafeInteger(size) || size <= 0 || !fitsFlash(offset, 1, available)) return [];
    return [{ ...region, size: Math.min(size, available - offset) }];
  });
}

export function searchBytes(input: string, mode: 'hex' | 'text') {
  if (!input || input.length > 512) return;
  if (mode === 'text') return new TextEncoder().encode(input);
  const groups = input.trim().split(/[\s,]+/);
  if (!groups.every(group => /^(?:0x)?(?:[0-9a-f]{2})+$/i.test(group))) return;
  const pairs = groups.map(group => group.replace(/^0x/i, '')).join('').match(/../g);
  if (pairs) return Uint8Array.from(pairs.map(pair => parseInt(pair, 16)));
}

// KMP bounds worst-case work for common patterns such as FF FF … 00.
// Wrap once, including matches spanning the start offset but never the file boundary.
export async function findBytes(bytes: Uint8Array, needle: Uint8Array, start: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!needle.length || needle.length > bytes.length) return -1;
  const prefix = new Uint32Array(needle.length);
  for (let i = 1, j = 0; i < needle.length; ++i) {
    while (j && needle[j] !== needle[i]) j = prefix[j - 1];
    if (needle[j] === needle[i]) ++j;
    prefix[i] = j;
  }
  const secondEnd = Math.min(bytes.length, start + needle.length - 1);
  for (const [from, end] of [[start, bytes.length], [0, secondEnd]]) {
    let matched = 0;
    for (let i = from; i < end; ++i) {
      if (i > from && (i - from) % scanChunk === 0) await yieldScan(signal);
      while (matched && needle[matched] !== bytes[i]) matched = prefix[matched - 1];
      if (needle[matched] === bytes[i] && ++matched === needle.length) return i + 1 - matched;
    }
  }
  return -1;
}

export async function blockOverview(bytes: Uint8Array, signal: AbortSignal) {
  signal.throwIfAborted();
  const total = Math.ceil(bytes.length / sectorBytes);
  const perBin = Math.max(1, Math.ceil(total / 64));
  const bins = [];
  let occupied = 0;
  for (let block = 0; block < total; block += perBin) {
    const stop = Math.min(total, block + perBin);
    let used = 0;
    for (let i = block; i < stop; i++) {
      const offset = i * sectorBytes;
      if (offset && offset % scanChunk === 0) await yieldScan(signal);
      const end = Math.min(bytes.length, offset + sectorBytes);
      for (let j = offset; j < end; ++j) {
        if (bytes[j] !== 0xff) { used++; break; }
      }
    }
    occupied += used;
    bins.push({
      offset: block * sectorBytes,
      end: Math.min(bytes.length, stop * sectorBytes),
      occupied: used,
      count: stop - block,
    });
  }
  return { bins, occupied, total };
}

export type StringPage = {
  rows: { offset: number; length: number; preview: string }[];
  next?: number;
};

export async function stringPage(bytes: Uint8Array, start: number, signal: AbortSignal): Promise<StringPage> {
  signal.throwIfAborted();
  const rows: StringPage['rows'] = [];
  let offset = start;
  for (let i = start; i <= bytes.length; i++) {
    if (i > start && (i - start) % scanChunk === 0) await yieldScan(signal);
    if (bytes[i] >= 32 && bytes[i] < 127) {
      if (rows.length === 32 && i - offset === 4) return { rows, next: offset };
      continue;
    }
    const length = i - offset;
    if (length >= 5) {
      const preview = String.fromCharCode(...bytes.subarray(offset, Math.min(i, offset + 120)));
      rows.push({ offset, length, preview });
    }
    offset = i + 1;
  }
  return { rows };
}
