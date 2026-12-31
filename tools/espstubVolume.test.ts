import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createFatfs } from './espstubFatfs';
import { createSpiffs } from './espstubSpiffs';
import { standaloneVolume } from './espstubVolume';

const fixture = (path: string) => new Uint8Array(readFileSync('../ESPStub/client/tests/fixtures/' + path));
const legacy = (path: string) => new Uint8Array(readFileSync('src/tests/fixtures/fs-images/' + path));

it.each([
  ['littlefs/littlefs_v2_0.bin', 'LittleFS', 0x83, '2.0'],
  ['littlefs/littlefs_v2_1.bin', 'LittleFS', 0x83, '2.1'],
  ['littlefs/littlefs-micropython1-25.bin', 'LittleFS', 0x83, '2.1'],
  ['spiffs/spiffs.bin', 'SPIFFS', 0x82, undefined],
  ['fat/fat.bin', 'FATFS', 0x81, undefined],
] as const)('opens the standalone ESPConnect fixture %s at offset zero', async (path, label, subtype, diskVersion) => {
  const bytes = legacy(path);
  expect(await standaloneVolume(bytes)).toEqual({
    label, type: 1, subtype, offset: 0, size: bytes.length, detectedFilesystem: label.toLowerCase(),
    diskVersion, fatBits: label === 'FATFS' ? 12 : undefined,
  });
});

it('accepts empty formatted volumes, raw FAT16 and wear-levelled FAT12', async () => {
  expect(await standaloneVolume(fixture('littlefs/empty.bin'))).toMatchObject({ diskVersion: '2.0' });
  expect(await standaloneVolume(createSpiffs(0x4000))).toMatchObject({ detectedFilesystem: 'spiffs' });
  expect(await standaloneVolume(fixture('fatfs/empty.bin'))).toMatchObject({ fatBits: 12 });
  expect(await standaloneVolume(createFatfs(0x6c0000, 16))).toMatchObject({ fatBits: 16 });
  const wl = fixture('fatfs/wl.bin');
  expect(await standaloneVolume(wl)).toMatchObject({ detectedFilesystem: 'fatfs', size: wl.length, fatBits: 12 });
});

it('rejects erased, unknown, truncated and corrupt data even if the signature survives', async () => {
  const fat = fixture('fatfs/demo.bin');
  fat[4096] ^= 1; // Allocation tables disagree.
  const littlefs = fixture('littlefs/demo.bin');
  const spiffs = createSpiffs(0x4000);
  spiffs[2 * 4096 + 252] ^= 1; // Bad block after both signature probes.
  for (const image of [new Uint8Array(), new Uint8Array(0x4000), new Uint8Array(0x4000).fill(255),
    fat, littlefs.subarray(4096), littlefs.subarray(1), spiffs]) {
    await expect(standaloneVolume(image)).resolves.toBeUndefined();
  }
});

it('rejects a broken LittleFS file chain even when its directory listing is intact', async () => {
  const bytes = fixture('littlefs/demo.bin');
  new DataView(bytes.buffer).setUint32(11 * 4096, 11, true); // The last data block points to itself.
  await expect(standaloneVolume(bytes)).resolves.toBeUndefined();
});
