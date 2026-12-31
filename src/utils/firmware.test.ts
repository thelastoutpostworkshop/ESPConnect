import { describe, expect, it } from 'vitest';
import { firmwareIssue, inspectFirmware, singleImageIssue } from './firmware';
import { FirmwareTargetError, planFlash } from './flashProgram';

const capacity = 0x40000;
const layout = { entries: [{ offset: 0x10000, size: 0x10000, type: 0 }], tableOffset: 0xc000 };

function image(id = 9, app = true) {
  const bytes = new Uint8Array(515).subarray(3);
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  bytes.set([0xe9, 1]);
  view.setUint16(12, id, true);
  view.setUint32(28, 256, true);
  if (app) {
    view.setUint32(32, 0xabcd5432, true);
    const put = (at: number, value: string) => bytes.set(new TextEncoder().encode(value), at);
    put(48, 'v1.0');
    put(80, 'Demo');
    put(112, '14:30');
    put(128, 'Dec 20 2026');
    put(144, 'v5.1');
  }
  return bytes;
}

describe('firmware preview', () => {
  it('reads the ESP-IDF descriptor and suggests only a single matching app slot', () => {
    const files = [{ name: 'test.bin', bytes: image() }];
    const [row] = inspectFirmware(files, 9, capacity, layout);
    expect(row).toMatchObject({
      chip: 'ESP32-S3', mismatch: false, suggestion: '0x10000',
      descriptor: { projectName: 'Demo', version: 'v1.0', date: 'Dec 20 2026', time: '14:30', idfVersion: 'v5.1' },
    });
    expect(inspectFirmware(files, 5, capacity, layout)[0]).toMatchObject({ mismatch: true, suggestion: '' });
    expect(inspectFirmware(files, 9, capacity, {
      ...layout, entries: [...layout.entries, { offset: 0x20000, size: 0x10000, type: 0 }],
    })[0].suggestion).toBe('');
  });

  it('prevents a standalone application from replacing the bootloader and keeps raw offsets available', () => {
    const [app, raw] = inspectFirmware([
      { name: 'app.bin', bytes: image() }, { name: 'data.bin', bytes: new Uint8Array(12) },
    ], 9, capacity, layout);
    expect(singleImageIssue(app, 0, capacity, layout)).toBe('appOffset');
    expect(singleImageIssue(app, 0x10000, capacity, layout)).toBeUndefined();
    expect(singleImageIssue(raw, 0x111, capacity, layout)).toBeUndefined();
  });

  it('leaves raw and truncated files alone, including inputs shorter than a header', () => {
    for (const length of [1, 2, 24, 31, 32, 40, 287]) {
      const [row] = inspectFirmware([{ name: 'bootloader.bin', bytes: image().slice(0, length) }], 9, capacity, layout);
      expect(row).toMatchObject({ id: undefined, descriptor: null, suggestion: '' });
    }
  });

  it('uses classic boot offsets and uploaded table geometry for a set of files', () => {
    const table = new Uint8Array(64).fill(0xff);
    const header = new DataView(table.buffer);
    header.setUint16(0, 0x50aa, true);
    table[2] = 0;
    header.setUint32(4, 0x20000, true);
    header.setUint32(8, 0x10000, true);
    const rows = inspectFirmware([
      { name: 'project.bootloader.bin', bytes: image(0, false) },
      { name: 'partitions.bin', bytes: table },
      { name: 'app.bin', bytes: image(0) },
    ], 0, capacity, layout);
    expect(rows.map(row => row.offset)).toEqual(['0x1000', '0xC000', '0x20000']);
    expect(firmwareIssue(rows, capacity, layout)).toBeUndefined();
    rows[2].offset = '0x10000';
    expect(firmwareIssue(rows, capacity, layout)).toBe('appOffset');
    rows[2].offset = '0x2ffff';
    expect(firmwareIssue(rows, capacity, layout)).toBe('boundary');
    rows[2].offset = '0x1x';
    expect(firmwareIssue(rows, capacity, layout)).toBe('range');
  });

  it('validates all targets, shared sectors and bounds before returning a single ordered plan', () => {
    const boot = { offset: 0, bytes: image(9, false) };
    const app = { offset: 0x10000, bytes: image() };
    const plan = (last: typeof boot) => planFlash({ kind: 'batch', images: [boot, last] }, capacity, 9);
    expect(plan(app).map(op => op.offset)).toEqual([0x10000, 0]);
    expect(() => plan({ ...app, bytes: image(5) })).toThrow(FirmwareTargetError);
    for (const offset of [0, 0x800, -1, NaN, 0x3ffff]) {
      expect(() => plan({ ...app, offset })).toThrow(RangeError);
    }
  });
});
