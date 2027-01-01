import { addImageParts } from '../utils/imageBuilder';
import { deflateRawSync, gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { unpackImages } from '../utils/imageBundle';
import { crc32, storeZip } from '../utils/partitionArchive';

const data = new TextEncoder().encode('program bytes');
const binary = new File([data], 'app.bin');
const manifest = (flash_files: Record<string, unknown>) =>
  new File([JSON.stringify({ flash_files })], 'flasher_args.json');
const zip = (bytes: Uint8Array) => new File([Uint8Array.from(bytes)], 'build.zip');

it('keeps single binaries and independent build files unchanged', async () => {
  const second = new File([data], 'bootloader.bin');
  expect((await unpackImages([binary]))[0].file).toBe(binary);
  expect(await unpackImages([binary, second])).toEqual([{ file: binary }, { file: second }]);
});

it('resolves flat browser selections and reports missing manifest components without inventing bytes', async () => {
  const args = manifest({ '0x10000': 'app.bin', '0x0': 'bootloader/bootloader.bin', '32768': 'parts.bin' });
  const boot = new File([data], 'bootloader.bin');
  const files = await unpackImages([args, binary, boot]);
  expect(files.map(({ offset }) => offset)).toEqual([0, 32768, 65536]);
  expect(files[0].file).toBe(boot);
  expect(files[1].file).toMatchObject({ name: 'parts.bin', size: 0 });
  expect(files[2].file).toBe(binary);
  expect((await unpackImages([args])).map(item => item.file.size)).toEqual([0, 0, 0]);
});

it('recognizes gzip by content, checks its trailer and expands it inside a ZIP with a relative manifest', async () => {
  const packed = Uint8Array.from(gzipSync(data));
  const [single] = await unpackImages([new File([packed], 'plain.bin')]);
  expect(await single.file.text()).toBe('program bytes');
  const archive = storeZip([
    { name: 'build/', bytes: new Uint8Array() },
    { name: 'build/app.bin.gz', bytes: packed },
    { name: 'build/flasher_args.json', bytes: new Uint8Array(await manifest({ '0x10000': 'app.bin' }).arrayBuffer()) },
    { name: 'README.txt', bytes: data },
  ]);
  const [entry] = await unpackImages([zip(archive)]);
  expect(entry.offset).toBe(65536);
  expect(entry.file.name).toBe('build/app.bin');
  expect(await entry.file.text()).toBe('program bytes');
  packed[packed.length - 7] ^= 1;
  await expect(unpackImages([new File([packed], 'app.bin.gz')])).rejects.toThrow('bundle');
});

it('checks DEFLATE ZIP lengths and CRC before returning a component', async () => {
  const compressed = Uint8Array.from(deflateRawSync(data));
  const bytes = storeZip([{ name: 'app.bin', bytes: compressed, crc: crc32(data) }]);
  const view = new DataView(bytes.buffer);
  const central = view.getUint32(bytes.length - 6, true);
  for (const start of [4, central + 6]) {
    view.setUint16(start + 4, 8, true);
    view.setUint32(start + 18, data.length, true);
  }
  const [entry] = await unpackImages([zip(bytes)]);
  expect(await entry.file.text()).toBe('program bytes');
  for (const start of [4, central + 6]) view.setUint32(start + 18, 3, true);
  await expect(unpackImages([zip(bytes)])).rejects.toThrow('large');
});

it('rejects unsafe paths, duplicate names, broken manifests and ambiguous offsets', async () => {
  for (const value of ['../app.bin', 'https://example.test/a', 'C:\\app.bin', '/app.bin', 'CON.bin', null]) {
    await expect(unpackImages([manifest({ '0x0': value })])).rejects.toThrow('bundle');
  }
  await expect(unpackImages([manifest({ '0x1000': 'a', '4096': 'b' })])).rejects.toThrow('bundle');
  await expect(unpackImages([binary, new File([data], 'App.BIN')])).rejects.toThrow('bundle');
  await expect(unpackImages([new File(['{'], 'flasher_args.json')])).rejects.toThrow('bundle');
});

it('rejects a damaged archive, mismatched names and unsafe ZIP paths', async () => {
  const bytes = storeZip([{ name: 'app.bin', bytes: data }]);
  const central = new DataView(bytes.buffer).getUint32(bytes.length - 6, true);
  await expect(unpackImages([zip(bytes.subarray(0, -2))])).rejects.toThrow('bundle');
  const damaged = bytes.slice();
  damaged[37] ^= 1;
  await expect(unpackImages([zip(damaged)])).rejects.toThrow('bundle');
  const unsafe = new TextEncoder().encode('../.bin');
  bytes.set(unsafe, 30);
  await expect(unpackImages([zip(bytes)])).rejects.toThrow('bundle');
  bytes.set(unsafe, central + 46);
  await expect(unpackImages([zip(bytes)])).rejects.toThrow('bundle');
});

it('caps the total size and number of files before reading them', async () => {
  await expect(unpackImages(Array(129).fill(binary))).rejects.toThrow('bundle');
  await expect(unpackImages([binary, { size: 64 * 1024 * 1024 } as File])).rejects.toThrow('large');
});

it('keeps missing manifest paths unresolved despite matching basenames elsewhere in a ZIP', async () => {
  const args = manifest({ '0x10000': 'release/app.bin' });
  for (const name of ['debug/app.bin', 'app.bin']) {
    const files = await unpackImages([zip(storeZip([
      { name: 'debug/', bytes: new Uint8Array() },
      { name: args.name, bytes: new Uint8Array(await args.arrayBuffer()) }, { name, bytes: data },
    ]))]);
    expect(files[0].file.size).toBe(0);
    const parts = await addImageParts([], files, () => undefined);
    expect(parts).toHaveLength(2);
    expect(parts[0].bytes).toHaveLength(0);
    expect(parts[1].offset).toBeUndefined();
  }
});
