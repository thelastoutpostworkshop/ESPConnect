import { espCrc32 } from '../../ESPStub/client/src/crc32';
import { addressSpace } from '../../ESPStub/client/src/flash';
import { readFilesystem, validatePaths } from '../../ESPStub/client/src/filesystem';
import { blockSize, type FilesystemEntry } from '../../ESPStub/client/src/fs-types';
import type { FilesystemEdit } from '../src/services/deviceBackend';

const utf8 = new TextEncoder();

export function canCreateLittlefs(size: number): boolean {
  // The first two blocks hold the root metadata pair.
  return Number.isSafeInteger(size) && size % blockSize === 0 && size >= 2 * blockSize && size <= addressSpace;
}

export function createLittlefs(size: number, version: '2.0' | '2.1'): Uint8Array {
  if (!canCreateLittlefs(size)) throw new RangeError('Invalid LittleFS partition size');
  if (version !== '2.0' && version !== '2.1') throw new RangeError('Unsupported LittleFS version');
  return formatLittlefs(size, version === '2.0' ? 0x20000 : 0x20001, 64);
}

// Formatting via the bundled codec resets a volume's name limit to 255, making
// it unmountable on ESP builds configured for 64. Write two fresh root commits
// with the original version, geometry and name limit. There are no data blocks.
function formatLittlefs(size: number, version: number, nameMax: number) {
  const image = new Uint8Array(size).fill(0xff);
  const page = 256;
  for (let block = 0; block < 2; block++) {
    const offset = block * blockSize;
    const view = new DataView(image.buffer, offset, blockSize);
    let position = 0;
    let previous = -1;
    function word(value: number) {
      view.setUint32(position, value, true);
      position += 4;
    }
    function tag(type: number, id: number, length: number) {
      const next = (type << 20) | (id << 10) | length;
      view.setUint32(position, previous ^ next);
      position += 4;
      previous = next;
    }

    word(block + 1); // Revision
    tag(0xff, 0, 8);
    image.set(utf8.encode('littlefs'), offset + position);
    position += 8;
    tag(0x201, 0, 24); // Inline superblock, standard file and attribute limits
    for (const field of [version, blockSize, size / blockSize, nameMax, 0x7fffffff, 1022]) word(field);
    if (version === 0x20001) {
      tag(0x5ff, 1023, 8); // LittleFS 2.1 forward CRC of the next erased page
      word(page);
      word(~espCrc32(image.subarray(offset + page, offset + 2 * page), 0));
    }
    tag(0x500, 1023, page - position - 4); // Commit CRC and erased padding
    word(~espCrc32(image.subarray(offset, offset + position), 0));
  }
  return image;
}

function checkEdit(entries: FilesystemEntry[], nameMax: number, change: Exclude<FilesystemEdit, { kind: 'format' }>) {
  const { path } = change;
  const paths = change.kind === 'rename' ? [path, change.newPath] : [path];
  validatePaths(paths);
  for (const target of paths) {
    if (target.split('/').some(name => /\p{Cs}/u.test(name) || utf8.encode(name).length > nameMax)) {
      throw new RangeError('Invalid LittleFS filename');
    }
    const parent = target.slice(0, target.lastIndexOf('/'));
    if (parent && !entries.some(entry => entry.path === parent && entry.type === 'dir')) {
      throw new Error('LittleFS parent directory missing');
    }
  }
  const existing = entries.find(entry => entry.path === path);
  if (change.kind === 'write') {
    if (existing?.type === 'dir') throw new Error('Cannot overwrite a LittleFS directory');
  } else if (change.kind === 'mkdir') {
    if (existing) throw new Error('LittleFS entry already exists');
  } else {
    if (!existing) throw new Error('LittleFS entry missing');
    if (change.kind === 'delete' && entries.some(entry => entry.path.startsWith(path + '/'))) {
      throw new Error('LittleFS directory is not empty');
    }
    if (change.kind === 'rename' &&
        (change.newPath.startsWith(path + '/') || entries.some(entry => entry.path === change.newPath))) {
      throw new Error('Invalid LittleFS destination');
    }
  }
}

export async function editLittlefs(image: Uint8Array, change: FilesystemEdit): Promise<Uint8Array> {
  const before = await readFilesystem(image.length,
    async block => image.subarray(block * blockSize, (block + 1) * blockSize), [], 'littlefs');
  if (!before.littlefs || !before.version || (before.status !== 'ok' && before.status !== 'empty')) {
    throw new Error('Invalid LittleFS image');
  }
  const { blockCount, nameMax } = before.littlefs;
  const version = before.version === '2.0' ? 0x20000 : 0x20001;
  if (change.kind === 'format') return formatLittlefs(image.length, version, nameMax);

  checkEdit(before.entries, nameMax, change);
  if (change.kind === 'write' && change.bytes.length > image.length) throw new RangeError('LittleFS file too large');

  // Use the existing LittleFS engine only for mutation. It mounts a private
  // copy, preserving user attributes and the current disk version. The editor
  // checks the resulting snapshot with ESPStub's independent TypeScript decoder.
  const { createLittleFSFromImage } = await import('../src/wasm/littlefs/index.js');
  const fs = await createLittleFSFromImage(image, { blockSize, blockCount });
  try {
    if (fs.getDiskVersion() !== version) throw new Error('LittleFS version mismatch');
    switch (change.kind) {
      case 'write': fs.writeFile(change.path, change.bytes); break;
      case 'mkdir': fs.mkdir(change.path); break;
      case 'delete': fs.deleteFile(change.path); break;
      case 'rename': fs.rename(change.path, change.newPath); break;
    }
    return fs.toImage();
  } finally {
    if ('cleanup' in fs && typeof fs.cleanup === 'function') fs.cleanup();
  }
}
