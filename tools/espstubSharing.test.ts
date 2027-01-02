import { expect, it, vi } from 'vitest';
import { openImage } from './offlineImage';
import { createSpiffs } from './espstubSpiffs';
import { sharingCopy, sharingRows } from '../src/utils/imageSharing';

const signal = new AbortController().signal;

async function fixture() {
  const bytes = Buffer.alloc(0x50000, 0xff);
  const parts = [
    [1, 2, 0x9000, 0x4000], [1, 3, 0xd000, 0x1000], [1, 0, 0xe000, 0x2000],
    [0, 0, 0x10000, 0x10000], [1, 0x82, 0x20000, 0x10000], [1, 4, 0x30000, 0x1000],
    [0x41, 0, 0x31000, 0x1000], [1, 0x80, 0x32000, 0x1000], [1, 1, 0x33000, 0x1000],
    [1, 5, 0x34000, 0x1000], [1, 2, 0x35000, 0x1000, 1], [1, 2, 0x36000, 0x1000, 2],
    [1, 3, 0x37000, 0x1000], [0x41, 0, 0x38000, 0x1000], [2, 0, 0x39000, 0x1000],
  ];
  parts.forEach(([type, subtype, offset, size, flags], i) => {
    const row = Buffer.alloc(32);
    row.set([0xaa, 0x50, type, subtype]);
    row.writeUInt32LE(offset, 4);
    row.writeUInt32LE(size, 8);
    row.write('duplicate', 12);
    row[28] = flags ?? 0;
    row.copy(bytes, 0x8000 + i * row.length);
    if (offset !== 0x37000) bytes[offset + size - 1] = i;
  });
  bytes.set(createSpiffs(0x10000), 0x20000);
  bytes.fill(0, 0x38000, 0x38020);
  bytes.set([0xe9, 1], 0x38000);
  bytes.writeUInt32LE(256, 0x38000 + 28);
  bytes.write('private boot data');
  bytes.write('private gap', 0x44000);
  const image = await openImage(new File([new Uint8Array(bytes)], 'private-name.bin'));
  if (image.kind !== 'backup') throw Error('Expected a backup');
  return { bytes, image };
}

it('clears only whole, selected data partitions and preserves even gaps, labels and trailing bytes', async () => {
  const { bytes, image } = await fixture();
  const eligible = sharingRows(image).filter(r => r.eligible);
  expect(eligible.map(r => r.entry.offset)).toEqual([0x9000, 0xd000, 0x20000, 0x30000, 0x31000, 0x32000]);
  expect(eligible.map(r => r.kind)).toEqual(['nvs', 'crash', 'volume', 'keys', 'custom', 'custom']);
  const copy = await sharingCopy(image, [0x20000, 0xd000, 0x31000, 0x9000], openImage, signal);
  const expected = Buffer.from(bytes);
  expected.fill(255, 0x9000, 0xe000);
  expected.fill(255, 0x20000, 0x30000);
  expected.fill(255, 0x31000, 0x32000);
  expect(copy.name).toBe('espconnect-copy.bin');
  expect(Buffer.from(copy.bytes).equals(expected)).toBe(true);
  expect(Buffer.from(image.bytes).equals(bytes)).toBe(true);
});

it('rejects protected and ambiguous selections before opening any copy', async () => {
  const { image } = await fixture();
  const reopen = vi.fn(openImage);
  for (const offsets of [[], [0], [0x8000], [0x9000, 0x9000], [0x9000, 0xe000], [0x10000], [0x33000],
    [0x34000], [0x35000], [0x36000], [0x37000], [0x38000], [0x39000], [0x44000]]) {
    await expect(sharingCopy(image, offsets, reopen, signal)).rejects.toThrow();
  }
  await expect(sharingCopy(image, [0x9000], reopen, AbortSignal.abort())).rejects.toThrow();
  expect(sharingRows({ ...image, partial: true })).toEqual([]);
  image.table.entries[1].offset = 0x9000;
  expect(sharingRows(image)).toEqual([]);
  await expect(sharingCopy(image, [0x9000], reopen, signal)).rejects.toThrow();
  expect(reopen).not.toHaveBeenCalled();
});

it('withholds copies when reopening detects altered layout, selected data, gap or executable bytes', async () => {
  const { image } = await fixture();
  for (const pos of [-1, 0x9fff, 0x10010, 0x44002, 0x4ffff]) {
    const close = vi.fn(async () => {});
    const reopen = async (file: File) => {
      const opened = await openImage(file);
      if (opened.kind !== 'backup') throw Error('Expected backup');
      opened.reader.close = close;
      if (pos === -1) opened.table.entries[0].size = 0x1000;
      else opened.bytes[pos] ^= 1;
      return opened;
    };
    await expect(sharingCopy(image, [0x9000], reopen, signal)).rejects.toThrow('Incorrect copy');
    expect(close).toHaveBeenCalledOnce();
  }
});
