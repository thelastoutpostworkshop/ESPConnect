import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { FirmwareTableError } from '../src/utils/flashProgram';
import { partitionImage, validatePartitionImages } from './espstubFirmware';

const capacity = 0x40000;
function partitionBytes() {
  const bytes = new Uint8Array(3072).fill(255);
  bytes.set([0xaa, 0x50, 0, 0]);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, 0x10000, true);
  view.setUint32(8, 0x20000, true);
  bytes.fill(0, 12, 32);
  bytes.set([0xeb, 0xeb], 32);
  bytes.set(createHash('md5').update(bytes.subarray(0, 32)).digest(), 48);
  return bytes;
}

it('validates a complete table before using offsets and ignores non-table bytes', () => {
  const valid = partitionBytes();
  expect(partitionImage(valid, capacity)).toMatchObject([{ offset: 0x10000, size: 0x20000 }]);
  const sector = new Uint8Array(4096).fill(255);
  sector.set(valid);
  expect(partitionImage(sector, capacity)).toHaveLength(1);
  expect(partitionImage(sector.subarray(64), capacity)).toBeUndefined();
  expect(partitionImage(valid, 0x10000)).toEqual([]);
  valid.fill(255, 32); // ESP-IDF also supports tables without checksums.
  expect(partitionImage(valid, capacity)).toHaveLength(1);
});

it('refuses truncated or corrupt tables before a single or batch write', () => {
  const valid = partitionBytes();
  const corrupt = valid.slice();
  corrupt[48] ^= 1;
  for (const bytes of [valid.slice(0, 32), valid.slice(0, 64), corrupt]) {
    expect(partitionImage(bytes, capacity)).toEqual([]);
    const image = { bytes, offset: 0x8000 };
    expect(() => validatePartitionImages({ kind: 'write', ...image, eraseFirst: false }, capacity, []))
      .toThrow(FirmwareTableError);
    expect(() => validatePartitionImages({ kind: 'batch', images: [image, { offset: 0, bytes: new Uint8Array(12) }] },
      capacity, [])).toThrow(FirmwareTableError);
  }
});
