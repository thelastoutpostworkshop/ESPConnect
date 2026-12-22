import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { espCrc32 } from '../../ESPStub/client/src/crc32';
import { inspectFilesystem } from '../../ESPStub/client/src/filesystem';
import { editFatfs } from './espstubFatfs';

const block = 4096;
const fixture = (name: string) =>
  readFileSync(new URL('../../ESPStub/client/tests/fixtures/fatfs/' + name + '.bin', import.meta.url));
const content = Uint8Array.from({ length: 8301 }, (_, i) => i % 251);

async function file(image: Uint8Array, path: string) {
  const result = await inspectFilesystem(image, [path]);
  expect(result.status).toBe('ok');
  return result.files[0].bytes;
}

// A fixed 16-entry root with a volume label, one unusable cluster and
// 512-byte sectors. This geometry exercises the FAT16 codec independently.
function fat16() {
  const volume = Buffer.alloc(5120 * 512);
  volume[0] = 0xeb;
  volume.writeUInt16LE(512, 11);
  volume[13] = 1;
  volume.writeUInt16LE(1, 14);
  volume[16] = 1;
  volume.writeUInt16LE(16, 17);
  volume.writeUInt16LE(5120, 19);
  volume[21] = 0xf8;
  volume.writeUInt16LE(20, 22);
  volume.writeUInt16LE(0xaa55, 510);
  volume.writeUInt16LE(0xfff8, 512);
  volume.writeUInt16LE(0xffff, 514);
  volume.writeUInt16LE(0xfff7, 518); // cluster 3
  volume.write('TESTLABEL  ', 21 * 512);
  volume[21 * 512 + 11] = 8;
  return volume;
}

// Independently rotate the ESP-IDF volume by a full cycle and three moves.
// The new spare sits in the middle of the allocation table and root area.
function rotated() {
  const image = fixture('wl');
  for (let i = 0; i < 20; i++) {
    const dest = (i % 17) * block;
    const source = ((i + 1) % 17) * block;
    image.copy(image, dest, source, source + block);
    image.fill(255, source, source + block);
  }
  for (const index of [17, 18]) {
    const state = image.subarray(index * block);
    state.writeUInt32LE(1, 8);
    state.writeUInt32LE(espCrc32(state.subarray(0, 60)), 60);
    const word = Buffer.alloc(4);
    for (let i = 0; i < 12; i++) {
      word.writeUInt32LE((state.readUInt32LE(28) + i) >>> 0);
      state.writeUInt32LE(espCrc32(word), 64 + i * 4);
    }
  }
  return image;
}

describe.each([
  ['raw', () => fixture('demo'), -1],
  ['wear levelled', () => fixture('wl'), 0],
  ['rotated', rotated, 3],
] as const)('FAT12 %s', (_, load, spare) => {
  it('preserves the original, metadata and unrelated files through a nested edit sequence', async () => {
    const original = load();
    const copy = Buffer.from(original);
    const nested = '/assets/docs/flight-recorder-Ω.txt';
    const previous = await file(original, nested);
    let image = await editFatfs(original, { kind: 'mkdir', path: '/My data' });
    image = await editFatfs(image, { kind: 'write', path: '/My data/sample.bin', bytes: content });
    image = await editFatfs(image, { kind: 'rename', path: '/My data', newPath: '/assets/Archive' });
    expect(await file(image, '/assets/Archive/sample.bin')).toEqual(content);
    image = await editFatfs(image, { kind: 'rename', path: nested, newPath: '/assets/Archive/read 🎶.txt' });
    expect(await file(image, '/assets/Archive/read 🎶.txt')).toEqual(previous);
    image = await editFatfs(image, { kind: 'delete', path: '/assets/docs' });
    image = await editFatfs(image, { kind: 'delete', path: '/assets/Archive/sample.bin' });
    expect(await file(image, '/assets/data.bin')).toEqual(await file(original, '/assets/data.bin'));
    expect(original.equals(copy)).toBe(true);
    expect(image.length).toBe(original.length);
    if (spare >= 0) {
      const start = spare * block;
      expect(original.subarray(start, start + block).equals(image.subarray(start, start + block))).toBe(true);
      expect(original.subarray(17 * block).equals(image.subarray(17 * block))).toBe(true);
    }
    const result = await inspectFilesystem(image);
    expect(result).toMatchObject({ fatBits: 12, wearLevelled: spare >= 0, fatfs: { usedClusters: 8 } });
    expect(result.entries.map(e => e.path)).not.toContain('/assets/docs');
    const empty = await editFatfs(image, { kind: 'format' });
    expect(await inspectFilesystem(empty)).toMatchObject({
      status: 'empty', fatBits: 12, wearLevelled: spare >= 0, fatfs: { ...result.fatfs, usedClusters: 0 },
    });
  });

  it('resizes an existing chain, releases empty files and supports case-only rename', async () => {
    let image = await editFatfs(load(), { kind: 'write', path: '/hello.txt', bytes: content });
    expect(await file(image, '/hello.txt')).toEqual(content);
    image = await editFatfs(image, { kind: 'write', path: '/hello.txt', bytes: new Uint8Array() });
    image = await editFatfs(image, { kind: 'rename', path: '/hello.txt', newPath: '/Hello.TXT' });
    expect(await file(image, '/Hello.TXT')).toHaveLength(0);
    expect((await inspectFilesystem(image)).fatfs?.usedClusters).toBe(7);
  });
});

it('grows a FAT16 subdirectory across fragmented clusters, respecting bad clusters, labels and 255 UTF-16 units', async () => {
  const original = fat16();
  const path = '/logs/' + 'z'.repeat(254) + 'ß';
  let image = await editFatfs(original, { kind: 'mkdir', path: '/logs' });
  image = await editFatfs(image, { kind: 'write', path, bytes: content });
  expect(await file(image, path)).toEqual(content);
  expect(await inspectFilesystem(image)).toMatchObject({ fatBits: 16, fatfs: { usedClusters: 20 } });
  image = await editFatfs(image, { kind: 'format' });
  // Quick format clears metadata. It does not wipe the old data clusters.
  expect(original.subarray(0, 22 * 512).equals(image.subarray(0, 22 * 512))).toBe(true);
  expect(await inspectFilesystem(image)).toMatchObject({ status: 'empty', fatBits: 16, fatfs: { usedClusters: 1 } });
});

it('selects distinct aliases for similar long names and rejects aliases that would shadow a live file', async () => {
  const long = '/filenameA.txt';
  let image = await editFatfs(fixture('empty'), { kind: 'write', path: long, bytes: new Uint8Array() });
  image = await editFatfs(image, { kind: 'write', path: '/filenameB.txt', bytes: content.subarray(0, 1) });
  const root = Buffer.from(image.subarray(2 * block));
  expect(root.subarray(32, 43).toString()).toBe('FILENA~1TXT');
  expect(root.subarray(96, 107).toString()).toBe('FILENA~2TXT');
  await expect(editFatfs(image, { kind: 'write', path: '/filena~1.txt', bytes: new Uint8Array() })).rejects.toThrow();
  expect(await file(image, long)).toHaveLength(0);
});

it('refuses a full root, invalid names, collisions, read-only files and damaged mirrors', async () => {
  await expect(editFatfs(fat16(), { kind: 'mkdir', path: '/' + 'a'.repeat(255) })).rejects.toThrow(/root/);
  const original = fixture('demo');
  for (const path of ['bad', '/a//b', '/bad.', '/no?', '/a/../b', '/' + 'x'.repeat(256), '/HELLO.TXT', '/assets']) {
    await expect(editFatfs(original, { kind: 'write', path, bytes: content })).rejects.toThrow();
  }
  await expect(editFatfs(original, { kind: 'delete', path: '/assets' })).rejects.toThrow(/not empty/);
  await expect(editFatfs(original, { kind: 'rename', path: '/assets', newPath: '/assets/docs/foo' })).rejects.toThrow();
  await expect(editFatfs(original, { kind: 'rename', path: '/assets', newPath: '/empty.txt' })).rejects.toThrow();
  original[3 * block + 11] |= 1;
  await expect(editFatfs(original, { kind: 'delete', path: '/hello.txt' })).rejects.toThrow(/Read-only/);
  original[block + 3] ^= 1;
  await expect(editFatfs(original, { kind: 'format' })).rejects.toThrow();
});

it('refuses a full volume without mutating the input', async () => {
  const original = fixture('empty');
  await expect(editFatfs(original, { kind: 'write', path: '/large.bin', bytes: content })).rejects.toThrow(/space/);
  expect(original.equals(fixture('empty'))).toBe(true);
});

it('keeps a directory terminator before stale records left by an older formatter', async () => {
  const original = fixture('empty');
  const root = 2 * block;
  original.write('STALE   TXT', root + 32);
  original[root + 43] = 0x20;
  const image = await editFatfs(original, { kind: 'write', path: '/new', bytes: new Uint8Array() });
  expect((await inspectFilesystem(image)).entries).toEqual([{ type: 'file', path: '/new', size: 0 }]);
  expect(image[root + 32]).toBe(0);
});

it('rejects changes in a directory whose long names hide ambiguous aliases', async () => {
  const first = await editFatfs(fixture('empty'), { kind: 'write', path: '/filenameA.txt', bytes: new Uint8Array() });
  // The third record's primary name duplicates the alias of the existing LFN.
  first.set(first.subarray(2 * block + 32, 2 * block + 64), 2 * block + 64);
  expect((await inspectFilesystem(first)).entries).toHaveLength(2);
  await expect(editFatfs(first, { kind: 'delete', path: '/filenameA.txt' })).rejects.toThrow(/alias/);
});
