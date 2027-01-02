import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { espCrc32 } from '../../ESPStub/client/src/crc32';
import { scanRecovery } from '../src/utils/imageRecovery';
import { openImage } from './offlineImage';

const scan = (bytes: Uint8Array) => scanRecovery(bytes, openImage, new AbortController().signal);
const fixture = (path: string) => readFileSync(new URL('../../ESPStub/client/tests/fixtures/' + path, import.meta.url));
function program(boot: boolean) {
  const data = Buffer.alloc(304);
  data.set([0xe9, 1, 2, 0x2f]);
  data.writeUInt16LE(9, 12);
  data.writeUInt32LE(256, 28);
  data.writeUInt32LE(boot ? 0x50 : 0xabcd5432, 32);
  data[303] = data.subarray(32, 288).reduce((xor, b) => xor ^ b, 0xef);
  return data;
}

it('finds independent executables and NVS pages after a damaged layout without treating private data as labels', async () => {
  const bytes = Buffer.alloc(0x2a001, 255).subarray(1);
  bytes.set(program(true), 0x1000);
  bytes.set([0xaa, 0x50], 0x8000);
  bytes.writeUInt32LE(0xfffffffe, 0x9000);
  bytes.writeUInt32LE(2, 0x9004);
  bytes[0x9008] = 0xfe;
  bytes.writeUInt32LE(espCrc32(bytes.subarray(0x9004, 0x901c)), 0x901c);
  bytes.set(program(false), 0x10000);
  bytes.set(program(false), 0x20000);
  bytes[0x20033] ^= 1;
  const original = Buffer.from(bytes);
  const result = await scan(bytes);
  expect(result.limited).toBe(false);
  expect(result.regions).toMatchObject([
    { kind: 'bootloader', offset: 0x1000, length: 304, verified: true },
    { kind: 'table', offset: 0x8000, verified: false },
    { kind: 'nvs', offset: 0x9000, length: 4096, verified: true },
    { kind: 'application', offset: 0x10000, length: 304, verified: true, target: 'ESP32-S3' },
    { kind: 'application', offset: 0x20000, verified: false },
  ]);
  expect(bytes.equals(original)).toBe(true);
});

it('extracts 3072 table bytes at a nonstandard offset without adjacent bytes', async () => {
  const bytes = Buffer.alloc(0x8400, 255);
  bytes.fill(0, 0x3000, 0x3020);
  bytes.set([0xaa, 0x50, 0, 16], 0x3000);
  bytes.writeUInt32LE(0x10000, 0x3004);
  bytes.writeUInt32LE(0x20000, 0x3008);
  expect((await scan(bytes)).regions).toEqual([{ kind: 'table', offset: 0x3000, length: 3072, verified: true }]);
});

it('recovers adjacent filesystem volumes and avoids double-counting the internal FAT boot sector', async () => {
  const volumes = [
    fixture('littlefs/demo.bin'),
    readFileSync(new URL('../src/tests/fixtures/fs-images/spiffs/spiffs.bin', import.meta.url)),
    fixture('fatfs/demo.bin'),
    fixture('fatfs/wl.bin'),
  ];
  const bytes = Buffer.concat([Buffer.alloc(4096), ...volumes, Buffer.alloc(5)]);
  const { regions } = await scan(bytes);
  let offset = 4096;
  expect(regions).toEqual(volumes.map((bytes, index) => {
    const region = { offset, length: bytes.length, kind: ['littlefs', 'spiffs', 'fatfs', 'fatfs'][index], verified: true };
    offset += bytes.length;
    return region;
  }));
});

it('rejects truncated filesystem copies and corrupt NVS headers', async () => {
  const bytes = Buffer.concat([Buffer.alloc(4096, 255), fixture('littlefs/demo.bin').subarray(0, 8192)]);
  bytes[0] = 0xfe;
  expect((await scan(bytes)).regions).toMatchObject([
    { kind: 'nvs', verified: false }, { kind: 'littlefs', length: 8192, verified: false },
  ]);
});

it('bounds false markers, handles a short tail and supports cancellation', async () => {
  const bytes = Buffer.alloc(4096 * 160 + 2, 255);
  for (let i = 0; i < bytes.length; i += 4096) bytes.set([0xaa, 0x50], i);
  const result = await scan(bytes);
  expect(result.limited).toBe(true);
  expect(result.regions.length).toBe(128);
  expect(result.regions.every(r => !r.verified)).toBe(true);
  expect(await scan(bytes.subarray(-2))).toEqual({ regions: [], limited: false });
  const controller = new AbortController();
  await expect(scanRecovery(bytes, openImage, controller.signal, () => controller.abort())).rejects.toMatchObject({ name: 'AbortError' });
});

it('reports a truncated application descriptor but never guesses a downloadable size', async () => {
  const bytes = Buffer.concat([Buffer.alloc(4096), program(false).subarray(0, 295)]);
  expect((await scan(bytes)).regions).toMatchObject([{ offset: 4096, kind: 'application', verified: false }]);
});

it('never treats the sole surviving LittleFS superblock as proof of an exact start', async () => {
  const bytes = Buffer.concat([fixture('littlefs/empty.bin'), Buffer.alloc(4096, 1)]);
  bytes.fill(255, 0, 4096);
  expect((await scan(bytes)).regions).toMatchObject([{ kind: 'littlefs', verified: false }]);
});

it('never exports a stale inner FAT disk after wear-levelling metadata corruption', async () => {
  const bytes = fixture('fatfs/wl.bin');
  bytes[bytes.length - 4096 + 32] ^= 1;
  expect((await scan(bytes)).regions).toEqual([{ offset: 0, length: bytes.length, kind: 'fatfs', verified: false }]);
});
