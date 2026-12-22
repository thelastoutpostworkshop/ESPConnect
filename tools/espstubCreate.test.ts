import { expect, it } from 'vitest';
import { emptyFilesystem, formatsForSize } from './espstubCreate';

it('offers only layouts supported at the selected partition size', async () => {
  expect(formatsForSize(1)).toEqual([]);
  expect(formatsForSize(4096)).toEqual(['fat12']);
  expect(formatsForSize(8192)).toEqual(['littlefs20', 'littlefs21', 'fat12']);
  expect(formatsForSize(0x10000)).toEqual(['littlefs20', 'littlefs21', 'spiffs', 'fat12']);
  expect(formatsForSize(0x6c0000)).toEqual(['littlefs20', 'littlefs21', 'spiffs', 'fat12', 'fat16']);
  expect(formatsForSize(0x1000000)).not.toContain('spiffs');
  expect(formatsForSize(0x1001000)).toEqual([]);
  await expect(emptyFilesystem('fat16', 0x10000, 0x10000)).rejects.toThrow(RangeError);
});

it.each(['littlefs20', 'littlefs21', 'spiffs', 'fat12', 'fat16'] as const)(
  'reconstructs %s byte for byte from changed sectors alone', async kind => {
    const offset = 0x1910000;
    const size = kind === 'fat16' ? 0x6c0000 : 0x10000;
    const { image, writes, detected } = await emptyFilesystem(kind, offset, size);
    expect(detected.detectedFilesystem).toBe(kind.startsWith('fat') ? 'fatfs' :
      kind.startsWith('littlefs') ? 'littlefs' : 'spiffs');
    const rebuilt = new Uint8Array(size).fill(0xff);
    for (const write of writes) {
      expect(write.offset % 4096).toBe(0);
      expect(write.bytes.length).toBe(4096);
      expect(write.bytes.some(byte => byte !== 0xff)).toBe(true);
      rebuilt.set(write.bytes, write.offset - offset);
    }
    expect(Buffer.from(image).equals(rebuilt)).toBe(true);
  },
);
