import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { inspectFilesystem } from '../../ESPStub/client/src/filesystem';
import { createSpiffsFromImage } from '../src/wasm/spiffs/index.js';
import { canCreateSpiffs, createSpiffs, editSpiffs } from './espstubSpiffs';

const fixture = readFileSync('src/tests/fixtures/fs-images/spiffs/spiffs.bin');
const content = new TextEncoder().encode('ESPConnect_SPIFFS_test\n');
const payload = Uint8Array.from({ length: 59001 }, (_, i) => (i * 37 + 13) % 256);

function volume(pageSize = 256, blocks = 24) {
  const image = new Uint8Array(4096 * blocks).fill(0xff);
  const view = new DataView(image.buffer);
  for (let block = 0; block < blocks; block++) {
    view.setUint16(block * 4096 + pageSize - 4, 0x529 ^ pageSize, true);
    view.setUint16(block * 4096 + pageSize - 2, block + 10, true);
  }
  return image;
}

describe('SPIFFS creation', () => {
  it.each([3, 32])('creates a writable ESP-IDF image with %i blocks', async blocks => {
    const size = blocks * 4096;
    expect(canCreateSpiffs(size)).toBe(true);
    const image = createSpiffs(size);
    const blank = await inspectFilesystem(image);
    expect(blank.status).toBe('empty');
    expect(blank.spiffs).toMatchObject({ blockCount: blocks, blockSize: 4096, pageSize: 256, usedPages: 0 });
    const expected = new Uint8Array(size).fill(0xff);
    const view = new DataView(expected.buffer);
    for (let block = 0; block < blocks; block++) {
      view.setUint16(block * 4096 + 252, 0x429 ^ (blocks - block), true);
    }
    expect(Buffer.from(image).equals(expected)).toBe(true);

    const wasmURL = pathToFileURL(resolve('src/wasm/spiffs/spiffs.wasm'));
    vi.stubGlobal('fetch', async () => new Response(readFileSync(wasmURL), {
      headers: { 'Content-Type': 'application/wasm' },
    }));
    try {
      const mounted = await createSpiffsFromImage(image, { wasmURL });
      await mounted.write('/native.txt', content);
      const check = await inspectFilesystem(await mounted.toImage(), ['/native.txt']);
      expect(check.files[0].bytes).toEqual(content);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('requires whole sectors, two spare blocks and a 16-bit page count', () => {
    expect(canCreateSpiffs(0xfff000)).toBe(true);
    for (const size of [-4096, 0, 8192, 12289, 0x1000000, 0x1001000, NaN, Infinity]) {
      expect(canCreateSpiffs(size)).toBe(false);
      expect(() => createSpiffs(size)).toThrow(RangeError);
    }
  });
});

describe('ESPStub SPIFFS editor', () => {
  it('edits a real image, including continuation indexes, then mounts it using the independent SPIFFS library', async () => {
    const original = Buffer.from(fixture);
    const added = await editSpiffs(fixture, { kind: 'write', path: '/logs/large', bytes: payload });
    const renamed = await editSpiffs(added, { kind: 'rename', path: '/logs/large', newPath: '/archive/out' });
    expect(fixture.equals(original)).toBe(true);
    expect(renamed.length).toBe(fixture.length);
    // Rename affects one index header only.
    expect(renamed.slice(4096).every((byte, i) => byte === added[4096 + i])).toBe(true);
    const check = await inspectFilesystem(renamed, ['/info.txt', '/archive/out']);
    expect(check.status).toBe('ok');
    expect(check.files[0].bytes).toEqual(content);
    expect(Buffer.from(check.files[1].bytes).equals(payload)).toBe(true);
    expect(check.entries.some(entry => entry.path === '/logs')).toBe(false);

    const wasmURL = pathToFileURL(resolve('src/wasm/spiffs/spiffs.wasm'));
    vi.stubGlobal('fetch', async () => new Response(readFileSync(wasmURL), {
      headers: { 'Content-Type': 'application/wasm' },
    }));
    try {
      const mounted = await createSpiffsFromImage(renamed, { wasmURL });
      expect(Buffer.from(await mounted.read('/archive/out')).equals(payload)).toBe(true);
      expect(await mounted.read('/info.txt')).toEqual(content);
      await mounted.write('/native.txt', content);
      const roundTrip = await inspectFilesystem(await mounted.toImage(), ['/native.txt', '/archive/out']);
      expect(roundTrip.files[0].bytes).toEqual(content);
      expect(Buffer.from(roundTrip.files[1].bytes).equals(payload)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([256, 512, 1024])('supports %i byte pages, overwrites, deletes and format', async pageSize => {
    const base = volume(pageSize);
    const empty = await editSpiffs(base, { kind: 'write', path: '/empty', bytes: new Uint8Array() });
    const added = await editSpiffs(empty, { kind: 'write', path: '/dir/é.txt', bytes: payload });
    const large = await inspectFilesystem(added, ['/dir/é.txt', '/empty']);
    expect(large.spiffs?.pageSize).toBe(pageSize);
    expect(Buffer.from(large.files[0].bytes).equals(payload)).toBe(true);
    expect(large.files[1].bytes.length).toBe(0);
    const overwritten = await editSpiffs(added, { kind: 'write', path: '/dir/é.txt', bytes: content });
    const deleted = await editSpiffs(overwritten, { kind: 'delete', path: '/empty' });
    const result = await inspectFilesystem(deleted, ['/dir/é.txt']);
    expect(result.files[0].bytes).toEqual(content);
    expect(result.entries.map(entry => entry.path)).toEqual(['/dir', '/dir/é.txt']);
    expect(result.spiffs?.usedPages).toBe(2);
    // A deleted first page is a tombstone until the last live page is gone.
    expect(new DataView(deleted.buffer).getUint16(0, true)).toBe(0);
    const formatted = await editSpiffs(deleted, { kind: 'format' });
    expect(Buffer.from(formatted).equals(base)).toBe(true);
    expect((await inspectFilesystem(formatted)).status).toBe('empty');
    const removed = await editSpiffs(deleted, { kind: 'delete', path: '/dir/é.txt' });
    expect(Buffer.from(removed).equals(base)).toBe(true);
  });

  it('preserves raw relative object names, application metadata and other objects', async () => {
    const base = await editSpiffs(volume(), { kind: 'write', path: '/abc', bytes: payload });
    base.set([97, 98, 99, 0], 256 + 13);
    base.set([42, 5, 6, 7], 256 + 45);
    const renamed = await editSpiffs(base, { kind: 'rename', path: '/abc', newPath: '/xyz' });
    const edited = await editSpiffs(renamed, { kind: 'write', path: '/xyz', bytes: content });
    expect(Array.from(edited.subarray(256 + 13, 256 + 17))).toEqual([120, 121, 122, 0]);
    expect(Array.from(edited.subarray(256 + 45, 256 + 49))).toEqual([42, 5, 6, 7]);
    expect((await inspectFilesystem(edited, ['/xyz'])).files[0].bytes).toEqual(content);
  });

  it('rejects ambiguous, unsafe and unsupported operations without mutating the source', async () => {
    const image = await editSpiffs(volume(256, 3), { kind: 'write', path: '/dir/file', bytes: content });
    const before = image.slice();
    for (const path of ['/dir/file/sub', '/dir', '/', '/a//b', '/../f', '/a\\b', '/\u0000', '/\ud800', '/' + 'é'.repeat(16)]) {
      await expect(editSpiffs(image, { kind: 'write', path, bytes: content })).rejects.toThrow();
    }
    await expect(editSpiffs(image, { kind: 'write', path: '/big', bytes: payload })).rejects.toThrow('full');
    await expect(editSpiffs(image, { kind: 'delete', path: '/dir' })).rejects.toThrow();
    await expect(editSpiffs(image, { kind: 'mkdir', path: '/folder' })).rejects.toThrow();
    const other = await editSpiffs(image, { kind: 'write', path: '/keep', bytes: content });
    await expect(editSpiffs(other, { kind: 'rename', path: '/dir/file', newPath: '/keep' })).rejects.toThrow();
    expect(Buffer.from(image).equals(before)).toBe(true);
    image[4096 * 2 + 252] ^= 1;
    await expect(editSpiffs(image, { kind: 'format' })).rejects.toThrow('Invalid SPIFFS image');
  });
});
