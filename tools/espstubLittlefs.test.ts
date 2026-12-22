import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFilesystem } from '../../ESPStub/client/src/filesystem';
import { blockSize } from '../../ESPStub/client/src/fs-types';
import type { FilesystemEdit } from '../src/services/deviceBackend';
import { canCreateLittlefs, createLittlefs, editLittlefs } from './espstubLittlefs';

const fixture = (path: string) => new Uint8Array(readFileSync(path));
const demo = '../ESPStub/client/tests/fixtures/littlefs/demo.bin';

beforeAll(() => {
  // The same loader uses fetch with a Vite asset URL in the browser.
  vi.stubGlobal('fetch', async (source: string | URL) => {
    const wasm = new URL('../src/wasm/littlefs/littlefs.wasm', import.meta.url);
    if (new URL(source).href !== wasm.href) throw new Error('Unexpected WASM asset');
    return new Response(readFileSync(wasm), { headers: { 'Content-Type': 'application/wasm' } });
  });
});
afterAll(() => vi.unstubAllGlobals());

async function snapshot(image: Uint8Array) {
  const result = await readFilesystem(image.length,
    async block => image.subarray(block * blockSize, (block + 1) * blockSize), [], 'littlefs', true);
  expect(result.status).toMatch(/^(ok|empty)$/);
  return { ...result, files: new Map(result.files.map(file => [file.path, file.bytes])) };
}

describe('LittleFS creation', () => {
  it.each(['2.0', '2.1'] as const)('creates a writable %s image with 64-byte names', async version => {
    for (const blocks of [2, 32]) {
      const size = blocks * blockSize;
      expect(canCreateLittlefs(size)).toBe(true);
      const image = createLittlefs(size, version);
      const blank = await snapshot(image);
      expect(blank.status).toBe('empty');
      expect(blank.version).toBe(version);
      expect(blank.littlefs).toEqual({ blockSize, blockCount: blocks, nameMax: 64, usedBlocks: 2 });
      const path = '/' + 'é'.repeat(32);
      const bytes = Uint8Array.of(1, 2, 3);
      // editLittlefs mounts the fresh image with the independent LittleFS WASM implementation.
      const written = await editLittlefs(image, { kind: 'write', path, bytes });
      const check = await snapshot(written);
      expect(check.files.get(path)).toEqual(bytes);
      expect(check.version).toBe(version);
      await expect(editLittlefs(image, { kind: 'write', path: path + 'x', bytes })).rejects.toThrow('filename');
    }
  });

  it('checks geometry and disk version before allocating an image', () => {
    expect(canCreateLittlefs(0x1000000)).toBe(true);
    for (const size of [-blockSize, 0, blockSize, blockSize * 2 + 1, 0x1001000, NaN, Infinity]) {
      expect(canCreateLittlefs(size)).toBe(false);
      expect(() => createLittlefs(size, '2.0')).toThrow(RangeError);
    }
    expect(() => createLittlefs(blockSize * 16, '2.2' as '2.1')).toThrow(RangeError);
  });
});

describe.each([
  { version: '2.0', path: demo, nameMax: 64 },
  { version: '2.1', path: 'src/tests/fixtures/fs-images/littlefs/littlefs_v2_1.bin', nameMax: 255 },
])('LittleFS $version editor', ({ version, path, nameMax }) => {
  it('stages directory and file edits with a fresh mount per change and preserves other files', async () => {
    const original = fixture(path);
    const before = await snapshot(original);
    let image: Uint8Array = original;
    const stage = async (change: FilesystemEdit) => {
      image = await editLittlefs(image, change);
      expect(image.length).toBe(original.length);
      const after = await snapshot(image);
      expect(after.version).toBe(version);
      expect(after.littlefs?.nameMax).toBe(nameMax);
      return after;
    };
    const bytes = Uint8Array.from({ length: 4500 }, (_, i) => i & 255);
    await stage({ kind: 'mkdir', path: '/trial' });
    await stage({ kind: 'write', path: '/trial/upload.bin', bytes });
    await stage({ kind: 'rename', path: '/trial', newPath: '/renamed' });
    const moved = await stage({ kind: 'rename', path: '/renamed/upload.bin', newPath: '/renamed/test.bin' });
    expect(moved.files.get('/renamed/test.bin')).toEqual(bytes);
    expect(moved.files.size).toBe(before.files.size + 1);
    const empty = await stage({ kind: 'write', path: '/renamed/test.bin', bytes: new Uint8Array() });
    expect(empty.files.get('/renamed/test.bin')).toHaveLength(0);
    await stage({ kind: 'delete', path: '/renamed/test.bin' });
    const final = await stage({ kind: 'delete', path: '/renamed' });
    expect(final.files).toEqual(before.files);
    expect(final.entries).toEqual(before.entries);
    expect(Buffer.from(original).equals(fixture(path))).toBe(true);
  });

  it('formats a mountable pair of superblocks preserving version, size and filename limits', async () => {
    const original = fixture(path);
    const image = await editLittlefs(original, { kind: 'format' });
    expect(image.length).toBe(original.length);
    const blank = await snapshot(image);
    expect(blank.entries).toEqual([]);
    expect(blank.version).toBe(version);
    expect(blank.littlefs).toEqual({ blockCount: image.length / blockSize, blockSize, nameMax, usedBlocks: 2 });
    expect(image.subarray(2 * blockSize).every(b => b === 0xff)).toBe(true);
    const bytes = Uint8Array.of(1, 2, 3);
    const file = '/' + 'x'.repeat(nameMax);
    const edited = await snapshot(await editLittlefs(image, { kind: 'write', path: file, bytes }));
    expect(edited.files.get(file)).toEqual(bytes);
    expect(edited.version).toBe(version);
  });
});

it('leaves the source untouched on invalid edits, collisions and insufficient space', async () => {
  const original = fixture(demo);
  const changes: FilesystemEdit[] = [
    { kind: 'write', path: '/./test', bytes: new Uint8Array() },
    { kind: 'write', path: '/assets', bytes: new Uint8Array() },
    { kind: 'write', path: '/huge', bytes: new Uint8Array(original.length - 1) },
    { kind: 'mkdir', path: '/' + 'é'.repeat(33) },
    { kind: 'mkdir', path: '/hello.txt' },
    { kind: 'mkdir', path: '/missing/child' },
    { kind: 'delete', path: '/' },
    { kind: 'delete', path: '/assets' },
    { kind: 'rename', path: '/empty.txt', newPath: '/hello.txt' },
    { kind: 'rename', path: '/assets', newPath: '/assets/docs/moved' },
  ];
  for (const change of changes) await expect(editLittlefs(original, change)).rejects.toThrow();
  expect(Buffer.from(original).equals(fixture(demo))).toBe(true);
  await expect(editLittlefs(new Uint8Array(original.length), { kind: 'format' })).rejects.toThrow();
});

it('keeps both sides of a split directory readable after overwriting a file', async () => {
  const original = fixture('../ESPStub/client/tests/fixtures/littlefs/split.bin');
  const { files } = await snapshot(original);
  const change = { kind: 'write', path: '/item-052.txt', bytes: Uint8Array.of(7, 8) } as const;
  files.set(change.path, change.bytes);
  const edited = await snapshot(await editLittlefs(original, change));
  expect(edited.files).toEqual(files);
});
