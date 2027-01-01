import { crc32 } from './partitionArchive';

const limit = 64 * 1024 * 1024;
const maxEntries = 128;
const decoder = new TextDecoder('utf-8', { fatal: true });
type Component = { file: File; offset?: number };

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('bundle');
}

function checkSize(bytes: number) {
  if (bytes > limit) throw RangeError('large');
}

// These names are only ever looked up in memory. Reject paths that would
// become ambiguous on Windows or if a component were saved separately.
function safeKey(path: string): string {
  check(path.length <= 1024 && path.split('/').every(part =>
    part.length && part.length <= 255 && !/[. ]$|[\p{Cc}\p{Cf}\\:*?"<>|]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)));
  return path.normalize().toUpperCase();
}

async function inflate(source: Blob, format: 'gzip' | 'deflate-raw', budget: number) {
  const reader = source.stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > budget) throw RangeError('large');
      parts.push(chunk.value);
    }
    return new Blob(parts);
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// Read ZIP32's central directory, including entries that use data descriptors.
// Check both headers before decompressing. Never trust declared output sizes.
async function unzip(source: File, budget: number, slots: number) {
  const bytes = new Uint8Array(await source.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = (p: number) => view.getUint16(p, true);
  const u32 = (p: number) => view.getUint32(p, true);
  let end = bytes.length - 22;
  const first = Math.max(0, end - 65535);
  while (end >= first && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  check(end >= first && u32(end + 4) === 0);
  const count = u16(end + 10);
  let pos = u32(end + 16);
  const directory = pos;
  check(count > 0 && count <= slots && count === u16(end + 8) && directory + u32(end + 12) === end);
  const names = new Set<string>();
  const files: File[] = [];
  const regions: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    check(pos + 46 <= end && u32(pos) === 0x02014b50 && u16(pos + 34) === 0);
    const flags = u16(pos + 8);
    const method = u16(pos + 10);
    const crc = u32(pos + 16);
    const packed = u32(pos + 20);
    const size = u32(pos + 24);
    const length = u16(pos + 28);
    const local = u32(pos + 42);
    check((flags & ~0x080e) === 0 && (method === 0 || method === 8));
    check((u16(pos + 40) & 0xf000) !== 0xa000); // symbolic link
    check(local + 30 <= directory && u32(local) === 0x04034b50);
    check(flags === u16(local + 6) && method === u16(local + 8) && length === u16(local + 26));
    if (!(flags & 8)) check(u32(local + 14) === crc && u32(local + 18) === packed && u32(local + 22) === size);
    const start = local + 30 + length + u16(local + 28);
    check(start + packed <= directory && regions.every(([a, b]) => start + packed <= a || local >= b));
    regions.push([local, start + packed]);
    const encoded = bytes.subarray(pos + 46, pos + 46 + length);
    pos += 46 + length + u16(pos + 30) + u16(pos + 32);
    check(pos <= end && encoded.every((value, index) => bytes[local + 30 + index] === value));
    const name = decoder.decode(encoded);
    const key = safeKey(name.replace(/\/$/, ''));
    check(!names.has(key));
    names.add(key);
    if (size > budget) throw RangeError('large');
    budget -= size;
    const input = source.slice(start, start + packed);
    const blob = method === 0 ? input : await inflate(input, 'deflate-raw', size);
    check(blob.size === size && crc32(new Uint8Array(await blob.arrayBuffer())) === crc);
    if (name.endsWith('/')) check(size === 0);
    else if (/\.(bin|app|img|csv|littlefs|spiffs|fat|fatfs|gz)$/i.test(name) || isManifest(name)) {
      files.push(new File([blob], name));
    }
  }
  check(pos === end && files.length);
  return { files, count, budget };
}

const isManifest = (name: string) => /(^|\/)flasher_args\.json$/i.test(name);

async function applyManifest(files: File[], flat: boolean): Promise<Component[]> {
  const components = new Map<string, File>();
  let manifest: File | undefined;
  for (const file of files) {
    const key = safeKey(file.name);
    check(!components.has(key));
    if (isManifest(file.name)) {
      check(!manifest && file.size <= 1024 * 1024);
      manifest = file;
    } else components.set(key, file);
  }
  if (!manifest) return files.map(file => ({ file }));
  const folder = manifest.name.slice(0, manifest.name.lastIndexOf('/') + 1);
  const mapping = JSON.parse(decoder.decode(await manifest.arrayBuffer()))?.flash_files;
  check(mapping && typeof mapping === 'object' && !Array.isArray(mapping));
  const entries = Object.entries(mapping);
  check(entries.length && entries.length <= maxEntries);
  const offsets = new Set<number>();
  const result: Component[] = [];
  for (const [key, value] of entries) {
    check(/^(?:0x[\da-f]+|\d+)$/i.test(key) && typeof value === 'string');
    const offset = Number(key);
    check(Number.isSafeInteger(offset) && offset < limit && !offsets.has(offset));
    offsets.add(offset);
    const path = value.replaceAll('\\', '/').replace(/^\.\//, '');
    const relative = safeKey(path);
    const name = safeKey(folder + path);
    // A browser file picker flattens files selected from build subfolders.
    const file = components.get(name) ?? (flat ? components.get(relative.split('/').at(-1)!) : undefined);
    if (file) components.delete(safeKey(file.name));
    result.push({ file: file ?? new File([], path), offset });
  }
  check(result.length + components.size <= maxEntries);
  return [...result.sort((a, b) => a.offset! - b.offset!), ...Array.from(components.values(), file => ({ file }))];
}

/** Local input only. A zero-size component with an offset denotes a missing manifest file. */
export async function unpackImages(files: File[]): Promise<Component[]> {
  check(files.length > 0 && files.length <= maxEntries);
  checkSize(files.reduce((sum, file) => sum + file.size, 0));
  try {
    const parts: File[] = [];
    let flat = true;
    let slots = maxEntries;
    let budget = limit;
    for (const file of files) {
      const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      if (magic[0] === 0x50 && magic[1] === 0x4b && magic[2] === 3 && magic[3] === 4) {
        flat = false;
        const archive = await unzip(file, budget, slots);
        slots -= archive.count;
        budget = archive.budget;
        parts.push(...archive.files);
      } else {
        check(--slots >= 0);
        budget -= file.size;
        if (budget < 0) throw RangeError('large');
        parts.push(file);
      }
    }
    // Allow one gzip layer, including firmware.bin.gz inside ZIP.
    for (const [i, part] of parts.entries()) {
      const magic = new Uint8Array(await part.slice(0, 2).arrayBuffer());
      if (magic[0] === 0x1f && magic[1] === 0x8b) {
        budget += part.size;
        const blob = await inflate(part, 'gzip', budget);
        budget -= blob.size;
        parts[i] = new File([blob], part.name.replace(/\.gz$/i, ''));
      }
    }
    return await applyManifest(parts, flat);
  } catch (error) {
    if (error instanceof RangeError && error.message === 'large') throw error;
    throw Error('bundle');
  }
}
