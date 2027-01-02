import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { openImage } from './offlineImage';
import { createFatfs, editFatfs } from './espstubFatfs';
import { createSpiffs, editSpiffs } from './espstubSpiffs';
import { createLittlefs } from './espstubLittlefs';
import { planTransfer, previewTransfer, readTransferVolume, transferRows, transferVolumes } from '../src/utils/imageTransfer';

const size = 0x20000;
const signal = new AbortController().signal;
const open = (bytes: Uint8Array) => openImage(new File([new Uint8Array(bytes)], 'destination.bin'));
const write = (path: string, ...data: number[]) => ({ kind: 'write' as const, path, bytes: Uint8Array.from(data) });

async function source() {
  let bytes = createSpiffs(size);
  for (const change of [write('/web/a', 1, 2), write('/web/b'), write('/file.txt', 7), write('/same', 99)]) {
    bytes = await editSpiffs(bytes, change);
  }
  return readTransferVolume(await open(bytes), 0, signal);
}

it('copies selected files across formats, retaining FAT spelling, unrelated files and the original', async () => {
  let bytes = createFatfs(size, 12);
  for (const change of [write('/FILE.TXT', 8), write('/untouched', 3), write('/same', 99)]) {
    bytes = await editFatfs(bytes, change);
  }
  const src = await source();
  const image = await open(bytes);
  const dest = await readTransferVolume(image, 0, signal, true);
  expect(transferRows(src, dest)).toMatchObject([
    { path: '/file.txt', target: '/FILE.TXT', action: 'replace' },
    { path: '/same', action: 'same' },
    { path: '/web/a', action: 'add' },
    { path: '/web/b', action: 'add' },
  ]);
  const selected = ['/web/a', '/web/b', '/file.txt'];
  const copy = await previewTransfer(image, 0, src, selected, openImage, signal);
  expect(copy.name).toBe('destination-edited.bin');
  const view = await readTransferVolume(await open(copy.bytes), 0, signal);
  expect(view.cachedFiles.size).toBe(5);
  expect(view.cachedFiles.get('/FILE.TXT')).toEqual(Uint8Array.of(7));
  expect(view.cachedFiles.get('/untouched')).toEqual(Uint8Array.of(3));
  expect(view.cachedFiles.get('/web/a')).toEqual(Uint8Array.of(1, 2));
  expect(view.cachedFiles.get('/web/b')).toEqual(new Uint8Array());
  const second = await previewTransfer(image, 0, src, ['/web/b'], openImage, signal);
  const next = await readTransferVolume(await open(second.bytes), 0, signal);
  expect(next.cachedFiles.get('/FILE.TXT')).toEqual(Uint8Array.of(8));
  expect(next.cachedFiles.has('/web/a')).toBe(false);
  expect(Buffer.from(image.bytes).equals(bytes)).toBe(true);
});

it('transfers into just one selected volume of a backup and refuses incomplete or protected destinations', async () => {
  const bytes = Buffer.alloc(size * 3, 255);
  for (let i = 1; i <= 2; i++) {
    const row = Buffer.alloc(32);
    row.set([0xaa, 0x50, 1, 0x82]);
    row.writeUInt32LE(i * size, 4);
    row.writeUInt32LE(size, 8);
    row.write('data' + i, 12);
    row.copy(bytes, 0x8000 + 32 * (i - 1));
    bytes.set(createSpiffs(size), i * size);
  }
  const image = await open(bytes);
  if (image.kind !== 'backup') throw Error('Not a backup');
  expect(transferVolumes(image, true).map(v => v.offset)).toEqual([size, 2 * size]);
  const src = await source();
  const copy = await previewTransfer(image, size * 2, src, ['/web/a'], openImage, signal);
  expect(Buffer.from(copy.bytes.subarray(0, size * 2)).equals(bytes.subarray(0, size * 2))).toBe(true);
  expect(Buffer.from(image.bytes).equals(bytes)).toBe(true);
  const view = await readTransferVolume(await open(copy.bytes), size * 2, signal);
  expect([...view.cachedFiles.keys()]).toEqual(['/web/a']);
  const partial = await open(bytes.subarray(0, 2 * size));
  expect(transferVolumes(partial).map(v => v.offset)).toEqual([size]);
  expect(transferVolumes(partial, true)).toEqual([]);
  image.table.entries[0].readOnly = true;
  image.table.entries[1].encrypted = true;
  expect(transferVolumes(image).map(v => v.offset)).toEqual([size]);
  await expect(previewTransfer(image, size, src, ['/web/a'], openImage, signal)).rejects.toThrow();
});

it('fails closed on ambiguous names, missing sources, blocked parents and insufficient space', async () => {
  const bytes = await editFatfs(createFatfs(size, 12), write('/WEB', 0));
  const dest = await readTransferVolume(await open(bytes), 0, signal);
  const src = await source();
  const bad = { ...src, cachedFiles: new Map([
    ['/file', Uint8Array.of(1)], ['/FILE', Uint8Array.of(2)], ['/File/sub', new Uint8Array()],
    ['/web/sub', Uint8Array.of(1)], ['/../unsafe', Uint8Array.of(1)], ['/huge', new Uint8Array(size)],
  ]) };
  for (const selection of [[], ['/missing'], ['/file', '/FILE'], ['/file', '/File/sub'], ['/web/sub'],
    ['/../unsafe'], ['/huge'], ['/FILE', '/FILE']]) {
    expect(() => planTransfer(bad, dest, selection)).toThrow();
  }
  const image = await open(bytes);
  await expect(previewTransfer(image, 0, src, ['/file.txt'], async () => image, signal)).rejects.toThrow();
  await expect(previewTransfer(image, 0, src, ['/file.txt'], openImage, AbortSignal.abort())).rejects.toThrow();
});

it('creates missing directories in a LittleFS destination', async () => {
  vi.stubGlobal('fetch', async (source: string | URL) => {
    const wasm = new URL('../src/wasm/littlefs/littlefs.wasm', import.meta.url);
    if (new URL(source).href !== wasm.href) throw Error('Unexpected WASM asset');
    return new Response(readFileSync(wasm), { headers: { 'Content-Type': 'application/wasm' } });
  });
  try {
    const image = await open(createLittlefs(size, '2.1'));
    const copy = await previewTransfer(image, 0, await source(), ['/web/a', '/web/b'], openImage, signal);
    const view = await readTransferVolume(await open(copy.bytes), 0, signal);
    expect(view.cachedFiles.get('/web/a')).toEqual(Uint8Array.of(1, 2));
    expect(view.cachedFiles.has('/web/b')).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('reviews a LittleFS import into a FAT12 image with both new and replaced data', async () => {
  const fixture = (format: string) => open(readFileSync(new URL(
    '../../ESPStub/client/tests/fixtures/' + format + '/demo.bin', import.meta.url)));
  const src = await readTransferVolume(await fixture('littlefs'), 0, signal);
  const image = await fixture('fatfs');
  const add = '/assets/docs/readme.txt';
  const replace = '/assets/data.bin';
  const first = await previewTransfer(image, 0, src, [add, replace], openImage, signal);
  expect(first.rows).toMatchObject([{ action: 'replace', path: replace }, { action: 'add', path: add }]);
  const second = await previewTransfer(image, 0, src, [add], openImage, signal);
  const output = await readTransferVolume(await open(second.bytes), 0, signal);
  expect(output.cachedFiles.get(add)).toEqual(src.cachedFiles.get(add));
  expect(output.cachedFiles.get(replace)).not.toEqual(src.cachedFiles.get(replace));
  expect(output.cachedFiles.has('/assets/docs/flight-recorder-Ω.txt')).toBe(true);
});
