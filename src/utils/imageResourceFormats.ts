import { crc32 } from './partitionArchive';

// Bound both compressed input and the combined uncompressed payload of a ZIP.
export const resourceLimit = 4 * 1024 * 1024;

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('resource');
}

async function decompress(bytes: Uint8Array, signal: AbortSignal, format: 'gzip' | 'deflate-raw', size: number) {
  signal.throwIfAborted();
  if (size > resourceLimit || bytes.length > resourceLimit) throw RangeError('resource');
  let cursor = 0;
  // Feed small pieces to the native inflater. A forged output length must not
  // cause it to enqueue a whole expanded archive before the first size check.
  const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (cursor >= bytes.length) return controller.close();
      controller.enqueue(new Uint8Array(bytes.subarray(cursor, cursor + 1024)));
      cursor += 1024;
    },
  });
  const reader = input.pipeThrough(new DecompressionStream(format), { signal }).getReader();
  const result = new Uint8Array(size);
  let written = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) break;
      check(written + chunk.value.length <= size);
      result.set(chunk.value, written);
      written += chunk.value.length;
    }
    check(written === size);
    return result;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function inflateResource(bytes: Uint8Array, signal: AbortSignal): Promise<Uint8Array> {
  signal.throwIfAborted();
  check(bytes.length >= 18);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const size = view.getUint32(bytes.length - 4, true);
  const output = await decompress(bytes, signal, 'gzip', size);
  check(crc32(output) === view.getUint32(bytes.length - 8, true));
  return output;
}

// A gzip header has no compressed size. Walk RFC 1951 blocks to find the
// member boundary, then check the exact member with the browser inflater.
// No output, match copies or untrusted filenames are produced by this pass.
export function gzipLength(bytes: Uint8Array) {
  const flags = bytes[3];
  check(!(flags & 0xe0));
  let offset = 10;
  if (flags & 4) offset += 2 + bytes[10] + 256 * bytes[11];
  for (const mask of [8, 16]) {
    if (!(flags & mask)) continue;
    offset = bytes.indexOf(0, offset) + 1;
    check(offset > 0);
  }
  if (flags & 2) offset += 2;
  let bit = offset * 8;
  function read(n: number) {
    check(bit + n <= (bytes.length - 8) * 8);
    const p = bit >>> 3;
    const word = bytes[p] | bytes[p + 1] << 8 | bytes[p + 2] << 16;
    const value = (word >>> (bit & 7)) & ((1 << n) - 1);
    bit += n;
    return value;
  }

  // Canonical Huffman codes are transmitted most-significant bit first.
  function tree(lengths: number[]) {
    const symbols: number[] = [];
    const first: number[] = [];
    const base: number[] = [];
    const stop: number[] = [];
    let code = 0;
    for (let n = 1; n <= 15; n++) {
      first[n] = code;
      base[n] = symbols.length - code;
      for (let i = 0; i < lengths.length; i++) {
        if (lengths[i] === n) { symbols.push(i); code++; }
      }
      check(code <= 1 << n);
      stop[n] = code;
      code *= 2;
    }
    return () => {
      let key = 0;
      for (let n = 1; n <= 15; n++) {
        key = key * 2 + read(1);
        if (key >= first[n] && key < stop[n]) return symbols[base[n] + key];
      }
      throw Error('resource');
    };
  }

  let last = 0;
  let output = 0;
  let blocks = 0;
  do {
    if (++blocks > 1024) throw RangeError('resource');
    last = read(1);
    const type = read(2);
    check(type !== 3);
    if (!type) {
      bit = (bit + 7) & ~7;
      const length = read(16);
      check((length ^ read(16)) === 65535);
      bit += length * 8;
      output += length;
      continue;
    }
    let lit, dist;
    if (type === 1) {
      lit = tree(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8));
      dist = tree(Array(32).fill(5));
    } else {
      const literalCount = 257 + read(5);
      const total = literalCount + 1 + read(5);
      const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
      const codes: number[] = [];
      const count = 4 + read(4);
      for (let i = 0; i < count; i++) codes[order[i]] = read(3);
      const next = tree(codes);
      const lengths: number[] = [];
      while (lengths.length < total) {
        const symbol = next();
        if (symbol < 16) lengths.push(symbol);
        else {
          check(symbol !== 16 || lengths.length);
          const repeat = symbol === 16 ? 3 + read(2) : symbol === 17 ? 3 + read(3) : 11 + read(7);
          lengths.push(...Array(repeat).fill(symbol === 16 ? lengths.at(-1) : 0));
        }
      }
      check(lengths.length === total && lengths[256]);
      lit = tree(lengths.slice(0, literalCount));
      dist = tree(lengths.slice(literalCount));
    }
    for (;;) {
      const symbol = lit();
      if (symbol === 256) break;
      if (symbol < 256) output++;
      else {
        check(symbol <= 285);
        const n = symbol - 257;
        const bits = Math.max(0, (n >> 2) - 1);
        output += n < 8 ? n + 3 : n === 28 ? 258 : 3 + ((4 + (n & 3)) << bits) + read(bits);
        const distance = dist();
        check(distance < 30);
        read(Math.max(0, (distance >> 1) - 1));
      }
      if (output > resourceLimit) throw RangeError('resource');
    }
  } while (!last);
  const end = Math.ceil(bit / 8) + 8;
  check(end <= bytes.length && new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(end - 4, true) === output);
  return end;
}

// Only inspect ZIP32 records in memory. Never resolve paths or create files.
// A comment, data descriptors or additional bytes may follow the last entry.
export async function zipLength(bytes: Uint8Array, signal: AbortSignal, charge: (size: number) => void,
  list?: (path: string, size: number) => void) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  for (let end = bytes.indexOf(0x50, 30); end !== -1 && end + 22 <= bytes.length; end = bytes.indexOf(0x50, end + 1)) {
    if (u32(end) !== 0x06054b50) continue;
    const directory = u32(end + 16);
    if (directory + u32(end + 12) !== end || directory < 30) continue;
    const count = u16(end + 10);
    const length = end + 22 + u16(end + 20);
    check(u32(end + 4) === 0 && length <= bytes.length && count > 0 && count === u16(end + 8));
    if (count > 128) throw RangeError('resource');
    let at = directory;
    let budget = resourceLimit;
    const ranges: [number, number][] = [];
    for (let n = 0; n < count; n++) {
      signal.throwIfAborted();
      check(at + 46 <= end && u32(at) === 0x02014b50 && !u16(at + 34));
      const local = u32(at + 42);
      check(local + 30 <= directory && u32(local) === 0x04034b50);
      const flags = u16(at + 8);
      const method = u16(at + 10);
      const size = u32(at + 24);
      const packed = u32(at + 20);
      const crc = u32(at + 16);
      const name = u16(at + 28);
      const start = local + 30 + name + u16(local + 28);
      check(!(flags & ~0x080e) && (method === 0 || method === 8));
      check(u16(local + 6) === flags && u16(local + 8) === method && u16(local + 26) === name);
      check(start + packed <= directory && ranges.every(([a, b]) => local >= b || start + packed <= a));
      ranges.push([local, start + packed]);
      if (!(flags & 8)) check(u32(local + 14) === crc && u32(local + 18) === packed && u32(local + 22) === size);
      check(bytes.subarray(at + 46, at + 46 + name).every((b, i) => b === bytes[local + 30 + i]));
      if (list) {
        const label = bytes.subarray(at + 46, at + 46 + Math.min(name, 512));
        list(new TextDecoder().decode(label).replace(/[\p{Cc}\p{Cf}]/gu, '�'), size);
      }
      at += 46 + name + u16(at + 30) + u16(at + 32);
      check(at <= end);
      if (size > budget) throw RangeError('resource');
      charge(size);
      budget -= size;
      const member = bytes.subarray(start, start + packed);
      const data = method === 0 ? member : await decompress(member, signal, 'deflate-raw', size);
      check(data.length === size && crc32(data) === crc);
    }
    check(at === end && ranges.some(([start]) => !start));
    return length;
  }
  throw Error('resource');
}

// Container validation only. The scanner never renders pixels or runs code.
function dimensions(width: number, height: number, length: number) {
  check(width && height);
  return { length, width, height, detail: width + ' × ' + height };
}

export function png(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  let pixels = false;
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = view.getUint32(at);
    const type = view.getUint32(at + 4);
    const end = at + 12 + size;
    check(end <= bytes.length && crc32(bytes.subarray(at + 4, end - 4)) === view.getUint32(end - 4));
    if (at === 8) check(type === 0x49484452 && size === 13); // IHDR
    else if (type === 0x49444154 && size) pixels = true; // IDAT
    else if (type === 0x49454e44) { // IEND
      check(!size && pixels);
      return dimensions(width, height, end);
    }
    at = end;
  }
  throw Error('resource');
}

export function gif(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const palette = (flags: number) => flags & 128 ? 6 << (flags & 7) : 0;
  let at = 13 + palette(bytes[10]);
  let frames = 0;
  while (at < bytes.length) {
    const marker = bytes[at++];
    if (marker === 0x3b && frames) return dimensions(view.getUint16(6, true), view.getUint16(8, true), at);
    if (marker === 0x21) at++; // extension label
    else {
      check(marker === 0x2c && view.getUint16(at + 4, true) && view.getUint16(at + 6, true));
      check(view.getUint16(at, true) + view.getUint16(at + 4, true) <= view.getUint16(6, true));
      check(view.getUint16(at + 2, true) + view.getUint16(at + 6, true) <= view.getUint16(8, true));
      at += 9 + palette(bytes[at + 8]);
      check(bytes[at] >= 2 && bytes[at] <= 8 && bytes[at + 1]); // LZW and first data block
      at++;
      frames++;
    }
    while (bytes[at]) at += 1 + bytes[at];
    at++;
  }
  throw Error('resource');
}

export function jpeg(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = 2;
  let width = 0;
  let height = 0;
  let scan = false;
  while (at < bytes.length) {
    if (scan) {
      at = bytes.indexOf(0xff, at);
      check(at >= 0);
    }
    check(bytes[at++] === 0xff);
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (scan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (scan && marker === 0xd9) return dimensions(width, height, at);
    check(marker >= 0xc0 && marker !== 0xd8 && marker !== 0xd9);
    const size = view.getUint16(at);
    check(size >= 2 && at + size <= bytes.length);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      check(size >= 11 && size === 8 + 3 * bytes[at + 7]);
      height = view.getUint16(at + 3);
      width = view.getUint16(at + 5);
    }
    scan = marker === 0xda;
    if (scan) check(size >= 8 && size === 6 + 2 * bytes[at + 2]);
    at += size;
  }
  throw Error('resource');
}
