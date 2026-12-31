import { describe, expect, it } from 'vitest';
import type { FlashPartitionOption } from '../types/flash-firmware';
import { affectedFlash, transferMeter } from '../utils/flashFeedback';
import { partitionArchive } from '../utils/partitionArchive';

function option(baseLabel: string, offset: number, size = 0x1000): FlashPartitionOption {
  return {
    baseLabel, label: baseLabel, offset, size, value: offset, offsetHex: '0x' + offset.toString(16),
    sizeText: String(size), typeHex: '0x01', subtypeHex: '0x82',
  };
}

describe('Flash Tools', () => {
  it('reports the inclusive range and only partitions touched, including partial overlaps', () => {
    const parts = [option('a', 0), option('b', 0x1000), option('c', 0x3000)];
    expect(affectedFlash(parts, 0x1000, 0x2000)).toEqual({ range: '0x1000 – 0x2FFF', names: ['b (0x1000)'] });
    expect(affectedFlash(parts, 0x1fff, 0x1002).names).toEqual(['b (0x1000)', 'c (0x3000)']);
    expect(affectedFlash(parts, 0x2000, 0x1000).names).toEqual([]);
  });

  it('estimates throughput after startup, dropping a stale estimate on retry or completion', () => {
    const meter = transferMeter();
    expect(meter(1024, 4096, 5000)).toBeUndefined();
    expect(meter(1536, 4096, 5100)).toBeUndefined();
    expect(meter(2048, 4096, 6000)).toEqual({ speed: '1.0', seconds: 2 });
    expect(meter(0, 4096, 9000)).toBeUndefined();
    expect(meter(2048, 4096, 10000)).toEqual({ speed: '2.0', seconds: 1 });
    expect(meter(4096, 4096, 11000)).toBeUndefined();
  });

  it('stores flat binary images plus a CSV, preserving exact bytes and escaping device labels', () => {
    const image = new TextEncoder().encode('123456789');
    const archive = partitionArchive([option('=../A,"B"', 0x1000, image.length)], [image]);
    const view = new DataView(archive.buffer);
    const end = archive.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    const central = view.getUint32(end + 16, true);
    expect(view.getUint32(central, true)).toBe(0x02014b50);
    expect(view.getUint32(central + 16, true)).toBe(0xcbf43926);
    const start = view.getUint32(central + 42, true);
    const body = start + 30 + view.getUint16(start + 26, true);
    const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
    expect(decode(archive.slice(start + 30, body))).toBe('0x1000__A_B_.bin');
    expect(archive.slice(body, body + image.length)).toEqual(image);
    const csv = body + image.length + 30;
    expect(decode(archive.slice(csv, central))).toContain('partitions.csvlabel,type,subtype,offset,size_bytes,file,crc32');
    expect(decode(archive.slice(csv, central))).toContain(`"'=../A,""B""",0x01,0x82,0x1000,9,0x1000__A_B_.bin,0xcbf43926`);
  });

  it('rejects incomplete and duplicate ranges', () => {
    const part = option('x', 0, 1);
    expect(() => partitionArchive([part], [])).toThrow();
    expect(() => partitionArchive([part], [new Uint8Array()])).toThrow();
    const image = new Uint8Array(1);
    expect(() => partitionArchive([part, part], [image, image])).toThrow();
  });
});
