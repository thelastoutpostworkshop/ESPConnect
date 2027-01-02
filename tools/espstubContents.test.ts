import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { espCrc32 } from '../../ESPStub/client/src/crc32';
import { scanVolumes } from './espstubContents';
import { createFatfs } from './espstubFatfs';
import { openImage } from './offlineImage';

const fixture = (name: string) => readFileSync(new URL('../../ESPStub/client/tests/fixtures/' + name + '.bin', import.meta.url));
const scan = (bytes: Uint8Array) => scanVolumes(bytes, new AbortController().signal);
const block = 4096;

function nvs(sequence: number) {
  const page = Buffer.alloc(block, 255);
  page.writeUInt32LE(0xfffffffe);
  page.writeUInt32LE(sequence, 4);
  page[8] = 0xfe;
  page.writeUInt32LE(espCrc32(page.subarray(4, 28)), 28);
  return page;
}

it('finds unaligned volumes inside an executable and reopens exactly the verified bytes', async () => {
  const disks = [
    fixture('littlefs/demo'),
    readFileSync(new URL('../src/tests/fixtures/fs-images/spiffs/spiffs.bin', import.meta.url)),
    fixture('fatfs/demo'),
    fixture('fatfs/wl'),
    Buffer.concat([nvs(2), nvs(3)]),
    createFatfs(0x204000, 16),
  ];
  const prefix = 0x80000 - 10; // LittleFS tag and name cross a scan chunk boundary
  const bytes = Buffer.concat([Buffer.alloc(prefix + 5), ...disks, Buffer.alloc(74, 255)]).subarray(5);
  bytes.set([0xe9, 1, 2, 0x2f]);
  bytes.writeUInt16LE(9, 12);
  bytes.writeUInt32LE(0x3c000020, 24);
  bytes.writeUInt32LE(bytes.length - 64, 28);
  const before = Buffer.from(bytes);
  const { limited, items } = await scan(bytes);
  expect(limited).toBe(false);
  expect(items.map(item => item.kind)).toEqual(['littlefs', 'spiffs', 'fatfs', 'fatfs', 'nvs', 'fatfs']);
  expect(items[2].detail).toBe('FAT12');
  expect(items[3].detail).toContain('WL');
  expect(items[5].detail).toBe('FAT16');
  let offset = prefix;
  for (const [index, disk] of disks.entries()) {
    const item = items[index];
    expect(item).toMatchObject({ offset, length: disk.length, confidence: 'verified' });
    const data = bytes.subarray(offset, offset + item.length);
    expect(data.equals(disk)).toBe(true);
    const image = await openImage(new File([new Uint8Array(data)], 'volume.bin'));
    expect(image.kind === 'filesystem' ? image.format : image.kind).toBe(item.kind);
    offset += disk.length;
  }
  expect(bytes.equals(before)).toBe(true);
});

it.each([256, 512, 1024])('distinguishes constant and descending SPIFFS signatures for %i byte pages', async page => {
  const buffer = Buffer.alloc(6 * block, 255);
  for (let i = 0; i < 6; i++) {
    buffer.writeUInt16LE(0x529 ^ page ^ (i < 3 ? 0 : 6 - i), i * block + page - 4);
  }
  const { items } = await scan(Buffer.concat([Buffer.alloc(1501), buffer]));
  expect(items).toEqual([0, 3].map(start => ({
    kind: 'spiffs', offset: 1501 + start * block, length: 3 * block, confidence: 'verified',
  })));
});

it('does not mistake a large SPIFFS volume for shorter disks at other page sizes', async () => {
  // The first 255 signatures also match 256-byte pages and a 255-block disk.
  const blocks = 1023;
  const offset = 1501;
  const bytes = Buffer.alloc(offset + blocks * block, 255);
  for (let i = 0; i < blocks; i++) bytes.writeUInt16LE(0x529 ^ 512 ^ (blocks - i), offset + i * block + 508);
  expect((await scan(bytes)).items).toEqual([
    { kind: 'spiffs', offset, length: blocks * block, confidence: 'verified' },
  ]);
  expect((await scan(bytes.subarray(0, -block))).items).toEqual([
    { kind: 'spiffs', offset, length: 0, confidence: 'probable' },
  ]);
});

it('rejects repeated program words that resemble a SPIFFS block countdown', async () => {
  const code = Buffer.alloc(6 * block);
  for (let i = 0; i < 3; i++) code.writeUInt16LE(0x429 ^ (1066 - i), i * block + 252);
  expect((await scan(code)).items).toEqual([]);
});

it('keeps incomplete or uncertain LittleFS regions out of verified results', async () => {
  const bytes = fixture('littlefs/demo');
  expect((await scan(bytes.subarray(0, 3 * block))).items).toEqual([
    { kind: 'littlefs', confidence: 'probable', offset: 0, length: 0 },
  ]);
  bytes.fill(255, 0, block);
  const onlySecond = Buffer.concat([bytes, Buffer.alloc(block, 1)]);
  expect((await scan(onlySecond)).items).toEqual([
    { kind: 'littlefs', confidence: 'possible', offset: block, length: 0 },
  ]);
});

it('does not export a stale inner FAT when the WL config is damaged', async () => {
  const wl = fixture('fatfs/wl');
  wl[wl.length - block + 32] ^= 1;
  expect((await scan(Buffer.concat([Buffer.alloc(23), wl]))).items).toEqual([
    { kind: 'fatfs', offset: 23, length: wl.length, detail: 'WL', confidence: 'probable' },
  ]);
});

it('ignores product text, corrupted NVS CRCs, fake boot sector endings and isolated SPIFFS magic', async () => {
  const noise = Buffer.alloc(5 * block, 255);
  noise.write('littlefs FAT32 SPIFFS', 8);
  noise[0] = 0xeb;
  noise.writeUInt16LE(0xaa55, 510);
  noise.writeUInt16LE(0x429, 252);
  noise.set(nvs(1), block);
  noise[block + 5] ^= 1;
  expect(await scan(noise)).toEqual({ items: [], limited: false });
});

it('recognizes FAT32 geometry with a backup boot sector without claiming a verified tree', async () => {
  const sectors = 67584;
  const image = Buffer.alloc(45 + sectors * 512);
  const boot = image.subarray(45);
  boot[0] = 0xeb;
  boot.writeUInt16LE(512, 11);
  boot[13] = 1;
  boot.writeUInt16LE(32, 14);
  boot[16] = 2;
  boot[21] = 0xf8;
  boot.writeUInt32LE(sectors, 32);
  boot.writeUInt32LE(528, 36);
  boot.writeUInt32LE(2, 44);
  boot.writeUInt16LE(6, 50);
  boot.writeUInt16LE(0xaa55, 510);
  boot.set(boot.subarray(0, 512), 6 * 512);
  expect((await scan(image.subarray(0, 1024))).items).toEqual([
    { kind: 'fat32', offset: 45, length: 0, confidence: 'possible' },
  ]);
  for (const sector of [32, 560]) {
    boot.writeUInt32LE(0x0ffffff8, sector * 512);
    boot.writeUInt32LE(0x0fffffff, sector * 512 + 4);
    boot.writeUInt32LE(0x0fffffff, sector * 512 + 8);
  }
  expect((await scan(image)).items).toEqual([
    { kind: 'fat32', offset: 45, length: sectors * 512, confidence: 'probable' },
  ]);
});

it('caps candidate validation, reports monotonic progress, handles short tails and supports cancellation', async () => {
  const bytes = Buffer.alloc(130 * (block + 1));
  for (let i = 0; i < 130; i++) bytes.set(nvs(i), i * (block + 1));
  const progress: number[] = [];
  const controller = new AbortController();
  const result = await scanVolumes(bytes, controller.signal, value => progress.push(value));
  expect(result.items.length).toBe(128);
  expect(result.limited).toBe(true);
  expect(progress[0]).toBe(0);
  expect(progress.at(-1)).toBe(1);
  expect(progress.every((p, i) => !i || p >= progress[i - 1])).toBe(true);
  expect(await scan(bytes.subarray(-4))).toEqual({ items: [], limited: false });
  await expect(scanVolumes(bytes, controller.signal, value => { if (value > 0) controller.abort(); }))
    .rejects.toMatchObject({ name: 'AbortError' });
});
