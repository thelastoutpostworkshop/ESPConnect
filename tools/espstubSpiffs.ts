import { inspectFilesystem, validatePaths } from '../../ESPStub/client/src/filesystem';
import { blockSize as eraseBlockSize } from '../../ESPStub/client/src/fs-types';
import type { FilesystemEdit } from '../src/services/deviceBackend';

// ESP-IDF SPIFFS uses 16-bit lookup entries and packed index headers.
// See ESPStub/client/src/spiffs.ts and ESP-IDF components/spiffs/spiffsgen.py.
const defaultPageSize = 256;
const free = 0xffff;
const deleted = 0;
const indexFlag = 0x8000;
const nameOffset = 13;
const metadataOffset = nameOffset + 32;
const firstPointer = metadataOffset + 4;
const continuationPointer = 8;
const dataOffset = 5;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function canCreateSpiffs(size: number): boolean {
  // Keep two spare blocks for GC. ESP-IDF checks the page count against a 16-bit spiffs_page_ix.
  return Number.isSafeInteger(size) && size % eraseBlockSize === 0 &&
    size >= 3 * eraseBlockSize && size / defaultPageSize <= 0xffff;
}

export function createSpiffs(size: number): Uint8Array {
  if (!canCreateSpiffs(size)) throw new RangeError('Invalid SPIFFS partition size');
  const image = new Uint8Array(size).fill(0xff);
  const view = new DataView(image.buffer);
  const blocks = size / eraseBlockSize;
  // SPIFFS_USE_MAGIC_LENGTH stores the low 16 bits before the erased lookup page counter.
  const magic = (0x20140529 ^ defaultPageSize) & 0xffff;
  for (let block = 0; block < blocks; block++) {
    view.setUint16(block * eraseBlockSize + defaultPageSize - 4, magic ^ (blocks - block), true);
  }
  return image;
}

function setName(image: Uint8Array, start: number, path: string, slash: boolean) {
  const raw = slash ? path : path.slice(1);
  const bytes = encoder.encode(raw);
  if (bytes.length >= 32 || decoder.decode(bytes) !== raw) throw new RangeError('Invalid SPIFFS name');
  image.fill(0, start + nameOffset, start + metadataOffset);
  image.set(bytes, start + nameOffset);
}

/** Edit a copy of a validated image. No firmware calls or mounted filesystem are needed. */
export async function editSpiffs(image: Uint8Array, change: FilesystemEdit): Promise<Uint8Array> {
  const output = Uint8Array.from(image);
  const info = await inspectFilesystem(output);
  if (!info.spiffs || (info.status !== 'ok' && info.status !== 'empty')) throw new Error('Invalid SPIFFS image');
  const { pageSize, blockSize, blockCount, usedPages } = info.spiffs;
  const perBlock = blockSize / pageSize;
  if (change.kind === 'format') {
    for (let block = 0; block < output.length; block += blockSize) {
      // Keep each lookup page's magic (constant or length-based) and erase counter.
      output.fill(0xff, block, block + pageSize - 4);
      output.fill(0xff, block + pageSize, block + blockSize);
    }
    return output;
  }
  if (change.kind !== 'write' && change.kind !== 'delete' && change.kind !== 'rename') {
    throw new RangeError('Unsupported SPIFFS operation');
  }
  const { path } = change;
  const target = change.kind === 'rename' ? change.newPath : path;
  validatePaths(change.kind === 'rename' ? [path, target] : [path]);
  for (const entry of info.entries) {
    if ((entry.path === target && (change.kind === 'rename' || entry.type === 'dir')) ||
        (entry.type === 'file' && target.startsWith(entry.path + '/'))) {
      throw new RangeError('SPIFFS path conflict');
    }
  }

  const view = new DataView(output.buffer);
  const lookup = (page: number) => Math.floor(page / perBlock) * blockSize + (page % perBlock - 1) * 2;
  const ids = new Set<number>();
  let source: { id: number; start: number; slash: boolean } | undefined;
  let hasAbsoluteNames = false;
  for (let page = 1; page < output.length / pageSize; page++) {
    if (page % perBlock === 0) continue;
    const id = view.getUint16(lookup(page), true);
    const start = page * pageSize;
    if (id === free || !(id & indexFlag) || view.getUint16(start + 2, true) !== 0) continue;
    const name = output.subarray(start + nameOffset, start + metadataOffset);
    const raw = decoder.decode(name.subarray(0, name.indexOf(0)));
    const slash = raw.startsWith('/');
    hasAbsoluteNames ||= slash;
    ids.add(id & ~indexFlag);
    if ((slash ? raw : '/' + raw) === path) source = { id: id & ~indexFlag, start, slash };
  }
  if (!source && change.kind !== 'write') throw new RangeError('Missing SPIFFS file');
  if (change.kind === 'rename' && source) {
    setName(output, source.start, target, source.slash);
    return output;
  }

  // Prefer existing spans, then holes in occupied blocks, then empty blocks.
  // Physical page 0xffff cannot be referenced by the 16-bit index.
  const indexes: number[] = [];
  const data: number[] = [];
  const holes: number[] = [];
  const empty: number[] = [];
  const touched = new Set<number>();
  const metadata = source ? output.slice(source.start + metadataOffset, source.start + firstPointer) : new Uint8Array(4);
  for (let block = 0; block < blockCount; block++) {
    const available: number[] = [];
    let occupied = false;
    for (let page = block * perBlock + 1; page < (block + 1) * perBlock; page++) {
      const offset = lookup(page);
      const id = view.getUint16(offset, true);
      if (id === free || id === deleted) {
        if (page !== free) available.push(page);
        continue;
      }
      occupied = true;
      if ((id & ~indexFlag) !== source?.id) continue;
      const start = page * pageSize;
      const span = view.getUint16(start + 2, true);
      (id & indexFlag ? indexes : data)[span] = page;
      view.setUint16(offset, deleted, true);
      output[start + 4] &= 0x7f;
      output.fill(0xff, start + dataOffset, start + pageSize);
      touched.add(block);
    }
    (occupied ? holes : empty).push(...available);
  }

  if (change.kind === 'write') {
    const payload = pageSize - dataOffset;
    const dataPages = Math.ceil(change.bytes.length / payload);
    const first = Math.floor((pageSize - firstPointer) / 2);
    const more = (pageSize - continuationPointer) / 2;
    const indexPages = 1 + Math.ceil(Math.max(0, dataPages - first) / more);
    // The mount's garbage collector needs two spare erase blocks.
    const required = usedPages - indexes.length - data.length + dataPages + indexPages;
    if (required > (blockCount - 2) * (perBlock - 1)) throw new RangeError('SPIFFS full');
    let id = source?.id ?? 1;
    if (!source) while (ids.has(id)) id++;
    if (id >= 0x7fff) throw new RangeError('No SPIFFS object IDs left');
    const slots = holes.concat(empty);
    let next = 0;
    function pageAt(previous: number | undefined, object: number, span: number) {
      const page = previous ?? slots[next++];
      if (page === undefined || page === free) throw new RangeError('SPIFFS full');
      touched.add(Math.floor(page / perBlock));
      const start = page * pageSize;
      output.fill(0xff, start, start + pageSize);
      view.setUint16(lookup(page), object, true);
      view.setUint16(start, object, true);
      view.setUint16(start + 2, span, true);
      output[start + 4] = object & indexFlag ? 0xf8 : 0xfc;
      return start;
    }
    let span = 0;
    for (let group = 0; group < indexPages; group++) {
      const start = pageAt(indexes[group], id | indexFlag, group);
      if (group === 0) {
        view.setUint32(start + 8, change.bytes.length, true);
        output[start + 12] = 1; // SPIFFS_TYPE_FILE
        setName(output, start, path, source?.slash ?? (hasAbsoluteNames || ids.size === 0));
        output.set(metadata, start + metadataOffset);
      }
      const firstIndex = group === 0 ? firstPointer : continuationPointer;
      for (let pos = firstIndex; pos + 2 <= pageSize && span < dataPages; pos += 2, span++) {
        const at = pageAt(data[span], id, span);
        view.setUint16(start + pos, at / pageSize, true);
        output.set(change.bytes.subarray(span * payload, (span + 1) * payload), at + dataOffset);
      }
    }
  }

  // SPIFFS treats a free first slot as a free block. Keep deleted markers
  // before live pages and return the unused tail to erased space.
  for (const block of touched) {
    let tail = true;
    for (let page = (block + 1) * perBlock - 1; page > block * perBlock; page--) {
      const offset = lookup(page);
      const id = view.getUint16(offset, true);
      if (id === deleted || id === free) {
        view.setUint16(offset, tail ? free : deleted, true);
        if (tail) output.fill(0xff, page * pageSize, (page + 1) * pageSize);
      } else {
        tail = false;
      }
    }
  }
  return output;
}
