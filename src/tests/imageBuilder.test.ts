import { describe, expect, it } from 'vitest';
import { addImageParts, imageLayout, mergeImage, MiB, type ImagePart } from '../utils/imageBuilder';

function binary(id: number, app: boolean) {
  const data = new Uint8Array(304);
  data.set([0xe9, 1, 2, 0x20]);
  data[12] = id;
  const view = new DataView(data.buffer);
  view.setUint32(28, 256, true);
  view.setUint32(32, app ? 0xabcd5432 : 0x50, true);
  data[303] = data.subarray(32, 288).reduce((checksum, b) => checksum ^ b, 0xef);
  return new File([data], app ? 'app.bin' : 'bootloader.bin');
}

const data = (offset: string, length = 512): ImagePart => ({ name: 'raw.bin', bytes: new Uint8Array(length), offset });
const slot = { label: 'factory', type: 0, subtype: 0, offset: 0x10000, size: 0x40000 };
const fs = { label: 'littlefs', type: 1, subtype: 0x83, offset: 0x50000, size: 0x20000 };
const table = { ...data('0x8000', 3072), table: [slot, fs] };
const noTable = () => undefined;

describe('offline image builder', () => {
  it('places the table, matching app, bootloader and named volume without changing the source files', async () => {
    const files = [
      new File([new Uint8Array([0xaa, 0x50])], 'partitions.bin'),
      binary(23, true), binary(23, false), new File(['filesystem'], 'littlefs.bin'),
    ];
    const parts = await addImageParts([], files.map(file => ({ file })), bytes => bytes[0] === 0xaa ? table.table : undefined);
    const { valid, rows } = imageLayout(parts, 4 * MiB, 23);
    expect(valid).toBe(true);
    expect(rows.map(row => row.start)).toEqual([0x8000, 0x10000, 0x2000, 0x50000]);
    const merged = mergeImage(parts, 4 * MiB);
    expect(merged.length).toBe(4 * MiB);
    for (const row of rows) expect(merged.slice(row.start, row.end)).toEqual(row.part.bytes);
    expect(merged.slice(0, 0x2000).every(x => x === 255)).toBe(true);
    expect(merged[merged.length - 1]).toBe(255);
    merged[0x10000] = 0;
    expect(parts[1].bytes[0]).toBe(0xe9);
  });

  it('preserves explicit offsets and fills a missing manifest component only on a unique match', async () => {
    const missing = await addImageParts([], [{ file: new File([], 'data/info.bin'), offset: 0xc000 }], noTable);
    expect(imageLayout(missing, MiB).valid).toBe(false);
    const file = new File(['data'], 'info.bin');
    const filled = await addImageParts(missing, [{ file }], noTable);
    expect(filled).toHaveLength(1);
    expect(mergeImage(filled, MiB)[0xc000]).toBe(100);
    const duplicate = await addImageParts([...missing, { ...missing[0], offset: '0xe000' }], [{ file }], noTable);
    expect(imageLayout(duplicate, MiB).valid).toBe(false);
  });

  it('rejects oversized uploads before reading them', async () => {
    await expect(addImageParts([], [{ file: { size: 64 * MiB + 1 } as File }], noTable)).rejects.toThrow('builderUx.limit');
  });

  it('blocks missing or misaligned offsets, overlaps and bad capacities even when export is called directly', () => {
    for (const offset of ['', '-1', '2e4', '0x100', '0x100000', '0xffffffffffffffff']) {
      expect(() => mergeImage([data(offset)], MiB)).toThrow();
    }
    expect(() => mergeImage([], MiB)).toThrow();
    expect(() => mergeImage([data('0x1000'), data('0', 4097)], MiB)).toThrow();
    expect(() => mergeImage([data('0')], 128 * MiB)).toThrow();
    expect(mergeImage([data('4096'), data('0', 4096)], MiB)[4096]).toBe(0);
  });

  it('rejects invalid, duplicate, intersecting and out-of-range partition tables and files crossing slot boundaries', () => {
    for (const entries of [[], [slot, slot], [{ ...slot, offset: 0x11000 }], [{ ...slot, size: MiB }]]) {
      expect(() => mergeImage([{ ...table, table: entries }], MiB)).toThrow();
    }
    expect(() => mergeImage([table, { ...table, offset: '0x9000' }], MiB)).toThrow();
    expect(() => mergeImage([table, data('0x6F000', 4097)], MiB)).toThrow();
    expect(() => mergeImage([table, data('0x10000')], MiB)).toThrow();
    expect(() => mergeImage([table, data('0x9000')], MiB)).toThrow();
  });

  it('refuses an ESP8266 executable even if added without a partition table', async () => {
    const bytes = new Uint8Array(32);
    bytes.set([0xe9, 1]);
    const view = new DataView(bytes.buffer);
    view.setUint32(4, 0x40100000, true);
    view.setUint32(8, 0x40100000, true);
    view.setUint32(12, 4, true);
    bytes[31] = 0xef;
    const parts = await addImageParts([], [{ file: new File([bytes], 'firmware.bin'), offset: 0x10000 }], noTable);
    expect(imageLayout(parts, MiB).rows[0].issue).toBe('builderUx.esp32');
  });

  it('refuses mismatched chips, wrong boot and app locations, truncated and corrupted executables', async () => {
    const [boot, app] = await addImageParts([], [{ file: binary(0, false) }, { file: binary(5, true) }], noTable);
    expect(() => mergeImage([boot, app], MiB)).toThrow();
    expect(() => mergeImage([boot], MiB, 5)).toThrow();
    expect(() => mergeImage([{ ...boot, offset: '0' }], MiB)).toThrow();
    expect(() => mergeImage([table, { ...app, offset: '0x20000' }], MiB)).toThrow();
    expect(() => mergeImage([table, { ...app, offset: '0x50000' }], MiB)).toThrow();
    const bytes = new Uint8Array(await binary(5, true).arrayBuffer());
    bytes[140] ^= 1;
    for (const buffer of [bytes, bytes.slice(0, 96)]) {
      const broken = await addImageParts([], [{ file: new File([buffer], 'app.bin'), offset: 0x10000 }], noTable);
      expect(() => mergeImage(broken, MiB)).toThrow();
    }
  });
});
