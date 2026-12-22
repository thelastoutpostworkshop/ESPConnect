import { inspectFilesystem, validatePaths } from '../../ESPStub/client/src/filesystem';
import { addressSpace } from '../../ESPStub/client/src/flash';
import { fatVolume } from '../../ESPStub/client/src/fs-signatures';
import { blockSize } from '../../ESPStub/client/src/fs-types';
import { wearLevelledVolume } from '../../ESPStub/client/src/fat-wl';
import type { FilesystemEdit } from '../src/services/deviceBackend';

const lfnFields = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30];
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const sectorBytes = 512;
const fatCopies = 2;

function creationLayout(size: number, bits: 12 | 16) {
  if (!Number.isSafeInteger(size) || size <= 0 || size % blockSize || size > addressSpace ||
      (bits !== 12 && bits !== 16)) return;

  const sectors = size / sectorBytes;
  // Reserve a boot sector, mirrored allocation tables and a fixed root (up to 128 slots).
  const rootSectors = Math.min(8, size / blockSize);
  const available = sectors - 1 - rootSectors;
  for (const sectorsPerCluster of bits === 12 ? [1, 2, 4, 8, 16] : [4, 2, 1]) {
    // Including the two reserved entries, find the first table size that fits
    // the clusters remaining after both copies have been allocated.
    for (let fatSectors = 1; fatCopies * fatSectors < available; fatSectors++) {
      const clusters = Math.floor((available - fatCopies * fatSectors) / sectorsPerCluster);
      if ((clusters + 2) * bits > fatSectors * sectorBytes * 8) continue;
      // FatFs treats 0xFF5 clusters as FAT12. When a smaller cluster is
      // possible, leave headroom for ESP-IDF tools that estimate FAT lengths
      // from the sector count. Never allocate IDs in the reserved 0xFF0 range.
      const minFat16 = sectorsPerCluster === 1 ? 0xff6 : 4096 + 16;
      if (bits === 12 ? clusters > 0 && clusters + 1 < 0xff0 : clusters >= minFat16 && clusters + 1 < 0xfff0) {
        return { sectors, rootSectors, sectorsPerCluster, fatSectors };
      }
      break;
    }
  }
}

export function canCreateFatfs(size: number, bits: 12 | 16): boolean {
  return !!creationLayout(size, bits);
}

/** Create a raw FAT volume at physical offset zero, without a wear-levelling wrapper. */
export function createFatfs(size: number, bits: 12 | 16): Uint8Array {
  const layout = creationLayout(size, bits);
  check(layout, 'Unsupported FAT partition size or type');
  const { sectors, rootSectors, sectorsPerCluster, fatSectors } = layout;
  const bytes = new Uint8Array(size);
  const boot = view(bytes);
  const ascii = new TextEncoder();
  bytes.set([0xeb, 0xfe, 0x90]);
  bytes.set(ascii.encode('MSDOS5.0'), 3);
  boot.setUint16(11, sectorBytes, true);
  bytes[13] = sectorsPerCluster;
  boot.setUint16(14, 1, true);
  bytes[16] = fatCopies;
  boot.setUint16(17, rootSectors * sectorBytes / 32, true);
  boot.setUint16(19, sectors, true);
  bytes[21] = 0xf8;
  boot.setUint16(22, fatSectors, true);
  boot.setUint16(24, 63, true);
  boot.setUint16(26, 255, true);
  bytes[36] = 0x80;
  bytes[38] = 0x29;
  boot.setUint32(39, Date.now(), true);
  bytes.set(ascii.encode(`NO NAME    FAT${bits}   `), 43);
  boot.setUint16(510, 0xaa55, true);

  // Only the reserved entries are in use. The empty root and free entries
  // remain zero, while unallocated data blocks stay physically erased.
  const reserved = bits === 12 ? [0xf8, 0xff, 0xff] : [0xf8, 0xff, 0xff, 0xff];
  for (let i = 0; i < fatCopies; i++) bytes.set(reserved, (1 + i * fatSectors) * sectorBytes);
  bytes.fill(0xff, (1 + fatCopies * fatSectors + rootSectors) * sectorBytes);
  return bytes;
}

function parts(path: string) {
  validatePaths([path]);
  const names = path.slice(1).split('/');
  for (const name of names) {
    check(name.length <= 255 && !/[<>:"|?*\p{Cs}\uffff]|[. ]$/u.test(name), 'Invalid FAT filename');
  }
  return names;
}

function shortName(record: Uint8Array) {
  const field = (start: number, end: number, lower: number) => {
    const value = String.fromCharCode(...record.subarray(start, end)).replace(/ +$/, '');
    return record[12] & lower ? value.toLowerCase() : value;
  };
  const extension = field(8, 11, 16);
  return field(0, 8, 8) + (extension ? '.' + extension : '');
}

// Store ordinary 8.3 names without LFN slots when case can be represented
// by the two NT flags. All other names get a unique DOS alias and VFAT slots.
function nameRecords(name: string, occupied: Set<string>, record: Uint8Array) {
  check(!occupied.has(name.toUpperCase()), 'FAT name already exists');
  const dot = name.lastIndexOf('.');
  let base = dot > 0 ? name.slice(0, dot) : name;
  let ext = dot > 0 ? name.slice(dot + 1) : '';
  const valid = /^[A-Za-z0-9!#$%&'()@^_`{}~-]*$/;
  const simple = base.length <= 8 && ext.length <= 3 && valid.test(base) && valid.test(ext);
  const mixed = (s: string) => /[a-z]/.test(s) && /[A-Z]/.test(s);
  const long = !simple || mixed(base) || mixed(ext);
  record[12] = long ? 0 : (/[a-z]/.test(base) ? 8 : 0) | (/[a-z]/.test(ext) ? 16 : 0);
  if (!simple) {
    const sanitize = (s: string) => Array.from(s, c => valid.test(c) ? c.toUpperCase() : '_').join('');
    const stem = sanitize(base);
    ext = sanitize(ext).slice(0, 3);
    let serial = 1;
    do {
      const suffix = '~' + serial++;
      base = stem.slice(0, 8 - suffix.length) + suffix;
    } while (occupied.has(base + (ext ? '.' + ext : '')));
  }
  record.set(new TextEncoder().encode(base.toUpperCase().padEnd(8) + ext.toUpperCase().padEnd(3)));
  const records = [record];
  if (long) {
    let sum = 0;
    for (const b of record.subarray(0, 11)) sum = (((sum & 1) << 7) + (sum >>> 1) + b) & 255;
    for (let start = 0; start < name.length; start += 13) {
      const lfn = new Uint8Array(32);
      lfn[0] = records.length | (start + 13 >= name.length ? 0x40 : 0);
      lfn[11] = 0x0f;
      lfn[13] = sum;
      const data = view(lfn);
      lfnFields.forEach((offset, i) => {
        const pos = start + i;
        data.setUint16(offset, pos < name.length ? name.charCodeAt(pos) : pos === name.length ? 0 : 0xffff, true);
      });
      records.unshift(lfn);
    }
  }
  return records;
}

function stamp(record: Uint8Array, created: boolean) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const data = view(record);
  if (created) {
    data.setUint16(14, time, true);
    data.setUint16(16, date, true);
  }
  data.setUint16(18, date, true);
  data.setUint16(22, time, true);
  data.setUint16(24, date, true);
}

function applyChange(bytes: Uint8Array, change: FilesystemEdit) {
  const data = view(bytes);
  const layout = fatVolume(data, 0, bytes.length);
  check(layout && layout.bits !== 32, 'Unsupported FAT layout');
  const { bits, copies, fatStart, fatBytes, rootStart, rootBytes, clusterBytes, clusters } = layout;
  const mask = (1 << bits) - 1;
  const limit = Math.min(clusters + 2, mask - 15);
  const clusterOffset = (id: number) => rootStart + rootBytes + (id - 2) * clusterBytes;

  // The two FAT12 entries in each three-byte group share their middle byte.
  function link(id: number, value?: number) {
    const offset = fatStart + Math.floor(id * bits / 8);
    const shift = bits === 12 && (id & 1) ? 4 : 0;
    if (value !== undefined) {
      for (let i = 0; i < copies; i++) {
        const pos = offset + i * fatBytes;
        const other = data.getUint16(pos, true) & ~(mask << shift);
        data.setUint16(pos, other | (value << shift), true);
      }
    }
    return (data.getUint16(offset, true) >>> shift) & mask;
  }

  // The independent reader has already checked the chains for cross-links,
  // loops, truncation and mismatching copies before any edits.
  function chain(first: number) {
    const ids: number[] = [];
    for (let id = first; id && id < mask - 7; id = link(id)) {
      check(id >= 2 && id < limit && ids.length < clusters, 'Invalid FAT chain');
      ids.push(id);
    }
    return ids;
  }

  function resize(ids: number[], count: number) {
    check(count <= limit - 2, 'Not enough FAT space');
    for (const id of ids.splice(count)) link(id, 0);
    for (let id = 2; id < limit && ids.length < count; id++) {
      if (link(id) === 0) ids.push(id);
    }
    check(ids.length === count, 'Not enough FAT space');
    ids.forEach((id, i) => link(id, ids[i + 1] ?? mask));
    return ids;
  }

  function* slots(dir: number) {
    const length = dir ? clusterBytes : rootBytes;
    for (const id of dir ? chain(dir) : [0]) {
      const start = dir ? clusterOffset(id) : rootStart;
      for (let i = 0; i < length; i += 32) yield start + i;
    }
  }

  function directory(dir: number) {
    const occupied = new Set<string>();
    const entries = new Map<string, { offsets: number[]; record: Uint8Array; first: number; isDir: boolean }>();
    let offsets: number[] = [];
    for (const pos of slots(dir)) {
      if (bytes[pos] === 0) break;
      const record = bytes.subarray(pos, pos + 32);
      if (record[0] === 0xe5) {
        offsets = [];
        continue;
      }
      if (record[11] === 0x0f) {
        offsets.push(pos);
        continue;
      }
      if (record[0] === 46 || (record[11] & 8)) continue;
      const alias = shortName(record);
      // LFN ordinal, checksum, terminator and encoding were validated on mount.
      const name = offsets.length
        ? String.fromCharCode(...offsets.slice().reverse().flatMap(p =>
            lfnFields.map(i => data.getUint16(p + i, true)))).split('\0')[0]
        : alias;
      check(!occupied.has(alias.toUpperCase()) && !occupied.has(name.toUpperCase()), 'Ambiguous FAT alias');
      occupied.add(alias.toUpperCase());
      occupied.add(name.toUpperCase());
      entries.set(name, { offsets: [...offsets, pos], record, first: data.getUint16(pos + 26, true), isDir: !!(record[11] & 16) });
      offsets = [];
    }
    return { entries, occupied };
  }

  function resolve(path: string) {
    const names = parts(path);
    const name = names.pop()!;
    let dir = 0;
    for (const parent of names) {
      const entry = directory(dir).entries.get(parent);
      check(entry?.isDir && !(entry.record[11] & 1), 'Missing or read-only FAT directory');
      dir = entry.first;
    }
    const entry = directory(dir).entries.get(name);
    check(!entry || !(entry.record[11] & 1), 'Read-only FAT entry');
    return { dir, name, entry };
  }

  function insert(dir: number, name: string, record: Uint8Array) {
    const records = nameRecords(name, directory(dir).occupied, record);
    const free: number[] = [];
    let atEnd = false;
    for (const pos of slots(dir)) {
      if (free.length === records.length) {
        // Keep a terminator even if discarded records follow the old one.
        if (atEnd) bytes[pos] = 0;
        break;
      }
      if (bytes[pos] === 0) atEnd = true;
      if (atEnd || bytes[pos] === 0xe5) free.push(pos);
      else free.length = 0;
    }
    if (free.length < records.length) {
      check(dir, 'FAT root directory is full');
      const ids = chain(dir);
      const start = ids.length;
      resize(ids, start + Math.ceil((records.length - free.length) * 32 / clusterBytes));
      for (const id of ids.slice(start)) {
        const offset = clusterOffset(id);
        bytes.fill(0, offset, offset + clusterBytes);
        for (let i = 0; i < clusterBytes; i += 32) free.push(offset + i);
      }
    }
    records.forEach((part, i) => bytes.set(part, free[i]));
  }

  if (change.kind === 'format') {
    // Quick format in the original geometry. Preserve the volume label, both
    // reserved entries, bad cluster markers and any non-filesystem padding.
    const labels: Uint8Array[] = [];
    for (const pos of slots(0)) {
      if (!bytes[pos]) break;
      const attr = bytes[pos + 11];
      if (bytes[pos] !== 0xe5 && attr !== 0x0f && (attr & 8)) labels.push(bytes.slice(pos, pos + 32));
    }
    bytes.fill(0, rootStart, rootStart + rootBytes);
    labels.forEach((record, i) => bytes.set(record, rootStart + i * 32));
    for (let id = 2; id < limit; id++) {
      if (link(id) !== mask - 8) link(id, 0);
    }
    return;
  }

  const { dir, name, entry } = resolve(change.path);
  if (change.kind === 'delete') {
    check(entry, 'Missing FAT entry');
    check(!entry.isDir || !directory(entry.first).entries.size, 'FAT directory is not empty');
    resize(chain(entry.first), 0);
    for (const pos of entry.offsets) bytes[pos] = 0xe5;
  } else if (change.kind === 'rename') {
    check(entry, 'Missing FAT entry');
    const target = resolve(change.newPath);
    check(!target.entry && !change.newPath.startsWith(change.path + '/'), 'Invalid FAT destination');
    if (entry.isDir && dir !== target.dir) {
      const parent = clusterOffset(entry.first) + 32;
      check(String.fromCharCode(...bytes.subarray(parent, parent + 11)) === '..         ' &&
        (bytes[parent + 11] & 16), 'Missing FAT parent reference');
      data.setUint16(parent + 26, target.dir, true);
    }
    const record = entry.record.slice();
    for (const pos of entry.offsets) bytes[pos] = 0xe5;
    insert(target.dir, target.name, record);
  } else if (change.kind === 'mkdir') {
    check(!entry, 'FAT name already exists');
    const [first] = resize([], 1);
    const offset = clusterOffset(first);
    bytes.fill(0, offset, offset + clusterBytes);
    const record = new Uint8Array(32);
    record[11] = 0x10;
    stamp(record, true);
    view(record).setUint16(26, first, true);
    record.fill(32, 0, 11);
    record[0] = 46;
    bytes.set(record, offset);
    bytes.set(record, offset + 32);
    bytes[offset + 33] = 46;
    data.setUint16(offset + 32 + 26, dir, true);
    insert(dir, name, record);
  } else {
    check(!entry?.isDir, 'Cannot overwrite a FAT directory');
    const content = change.bytes;
    const ids = resize(chain(entry?.first ?? 0), Math.ceil(content.length / clusterBytes));
    ids.forEach((id, i) => {
      const block = content.subarray(i * clusterBytes, (i + 1) * clusterBytes);
      const start = clusterOffset(id);
      bytes.set(block, start);
      bytes.fill(0, start + block.length, start + clusterBytes);
    });
    const record = entry?.record ?? new Uint8Array(32);
    record[11] |= 0x20;
    stamp(record, !entry);
    view(record).setUint16(26, ids[0] ?? 0, true);
    view(record).setUint32(28, content.length, true);
    if (!entry) insert(dir, name, record);
  }
}

export async function editFatfs(image: Uint8Array, change: FilesystemEdit): Promise<Uint8Array> {
  const output = new Uint8Array(image);
  const before = await inspectFilesystem(output);
  check(before.format === 'fatfs' && (before.status === 'ok' || before.status === 'empty'),
    'Expected a validated FAT12 or FAT16 image');

  // Use views of the physical copy supplied to the existing WL mapper. This
  // preserves rotated sectors, dummy, journals and safe-mode recovery blocks.
  const wl = await wearLevelledVolume(output.length, async i =>
    output.subarray(i * blockSize, (i + 1) * blockSize));
  if (wl) {
    const bytes = new Uint8Array(wl.size);
    const blocks: Uint8Array[] = [];
    for (let i = 0; i < wl.size / blockSize; i++) {
      blocks.push(await wl.read(i));
      bytes.set(blocks[i], i * blockSize);
    }
    applyChange(bytes, change);
    blocks.forEach((block, i) => block.set(bytes.subarray(i * blockSize, (i + 1) * blockSize)));
  } else {
    applyChange(output, change);
  }
  const after = await inspectFilesystem(output);
  check((after.status === 'ok' || after.status === 'empty') &&
    after.fatBits === before.fatBits && after.wearLevelled === before.wearLevelled, 'FAT edit failed verification');
  return output;
}
