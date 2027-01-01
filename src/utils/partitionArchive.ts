import type { FlashPartitionOption } from '../types/flash-firmware';

const encoder = new TextEncoder();

// ZIP uses the IEEE CRC32 of the original bytes for every entry.
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Flash images are bounded to tens of MiB. ZIP32 STORE needs no compression
// library, network requests or asynchronous processing after a verified read.
export function storeZip(entries: { name: string; bytes: Uint8Array; crc?: number }[]) {
  // Partition contents are untrusted. Reject unsafe extraction paths, Windows
  // device names, and names that collapse together on common host filesystems.
  const seen = new Map<string, string>();
  for (const { name } of entries) {
    const path = name.endsWith('/') ? name.slice(0, -1) : name;
    const parts = path.split('/');
    if (parts.some(part => !part || /[. ]$|[\x00-\x1f\\:*?"<>|]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
      throw new Error('Unsafe ZIP path');
    }
    const key = path.normalize().toUpperCase();
    if (seen.has(key)) throw new Error('Duplicate ZIP path');
    seen.set(key, name);
  }
  for (const [key, name] of seen) {
    const parent = key.lastIndexOf('/');
    if (parent >= 0 && seen.get(key.slice(0, parent)) !== name.slice(0, name.lastIndexOf('/', name.length - 2) + 1)) {
      throw new Error('Invalid ZIP parent');
    }
  }
  const files = entries.map(entry => ({
    name: encoder.encode(entry.name), bytes: entry.bytes, crc: entry.crc ?? crc32(entry.bytes),
  }));
  const directory = files.reduce((n, f) => n + 30 + f.name.length + f.bytes.length, 0);
  const records = files.reduce((n, f) => n + 46 + f.name.length, 0);
  if (files.length >= 0xffff || files.some(f => f.name.length > 0xffff) || directory + records + 22 >= 0xffffffff) {
    throw new RangeError('ZIP32 limit exceeded');
  }
  const data = new Uint8Array(directory + records + 22);
  const view = new DataView(data.buffer);
  const short = (at: number, n: number) => view.setUint16(at, n, true);
  const long = (at: number, n: number) => view.setUint32(at, n, true);
  let local = 0;
  let central = directory;
  for (const { name, bytes, crc } of files) {
    long(local, 0x04034b50);
    long(central, 0x02014b50);
    short(central + 4, 20);
    if (name.at(-1) === 47) long(central + 38, 0x10); // DOS directory attribute
    // Local and central headers share these fields starting at version needed.
    for (const at of [local + 4, central + 6]) {
      short(at, 20);
      if (name.some(byte => byte >= 128)) short(at + 2, 0x0800); // UTF-8 filenames
      short(at + 8, 0x21); // 1980-01-01, a valid and reproducible DOS date.
      long(at + 10, crc);
      long(at + 14, bytes.length);
      long(at + 18, bytes.length);
      short(at + 22, name.length);
    }
    long(central + 42, local);
    data.set(name, central + 46);
    data.set(name, local + 30);
    data.set(bytes, local + 30 + name.length);
    central += 46 + name.length;
    local += 30 + name.length + bytes.length;
  }
  long(central, 0x06054b50);
  short(central + 8, files.length);
  short(central + 10, files.length);
  long(central + 12, records);
  long(central + 16, directory);
  return data;
}

export function partitionArchive(options: readonly FlashPartitionOption[], images: readonly Uint8Array[]) {
  if (!options.length || images.length !== options.length) throw new Error('Incomplete partition batch');
  const lines = ['label,type,subtype,offset,size_bytes,file,crc32'];
  const files = options.map((part, i) => {
    const bytes = images[i];
    if (bytes?.length !== part.size || !bytes.length) throw new Error('Incomplete partition image');
    // The label comes from the board. Keep paths flat, unique and free of reserved filenames.
    const id = part.baseLabel.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60);
    const offset = '0x' + part.offset.toString(16).toUpperCase();
    const name = offset + '_' + id + '.bin';
    const crc = crc32(bytes);
    const label = part.baseLabel.replace(/[\x00-\x1f]/g, ' ').replace(/"/g, '""');
    const safeLabel = /^\s*[=+@-]/.test(label) ? "'" + label : label;
    lines.push(['"' + safeLabel + '"', part.typeHex, part.subtypeHex, offset, part.size, name,
      '0x' + crc.toString(16).padStart(8, '0')].join(','));
    return { name, bytes, crc };
  });
  if (new Set(options.map(part => part.offset)).size !== options.length) throw new Error('Duplicate partition offset');
  const bytes = encoder.encode(lines.join('\r\n') + '\r\n');
  return storeZip([...files, { name: 'partitions.csv', bytes, crc: crc32(bytes) }]);
}
