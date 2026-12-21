import { describe, expect, it } from 'vitest';
import { fitsFlash, flashNumber, maxProgramBytes, planFlash, sectorSize } from './flashProgram';

const capacity = 4 * sectorSize;
const erase = { kind: 'erase', offset: 0, length: sectorSize } as const;

describe('ESPStub flash programming', () => {
  it('accepts only whole decimal or hexadecimal inputs within the detected flash', () => {
    expect(flashNumber(' 0X1FF ')).toBe(511);
    expect(flashNumber('000123')).toBe(123);
    expect(fitsFlash(0, capacity, capacity)).toBe(true);
    expect(fitsFlash(capacity - 1, 1, capacity)).toBe(true);
    expect(fitsFlash(capacity - 1, 2, capacity)).toBe(false);
    for (const text of ['', ' ', '-1', '1.5', '0b101', '3e3', '0x2zz', '12h', '9'.repeat(400)]) {
      expect(fitsFlash(flashNumber(text), 1, capacity), text).toBe(false);
    }
  });

  it('rejects impossible chips, partial sector erases and invalid write ranges before opening', () => {
    for (const size of [0, 4095, 4097, NaN, maxProgramBytes + sectorSize]) {
      expect(() => planFlash(erase, size)).toThrow(RangeError);
    }
    for (const [offset, length] of [[-1, sectorSize], [1, sectorSize], [0, 0], [0, 4095], [capacity, 4096]]) {
      expect(() => planFlash({ ...erase, offset, length }, capacity)).toThrow(RangeError);
    }
    for (const length of [0, 2]) {
      expect(() => planFlash({
        kind: 'write', offset: capacity - 1, bytes: new Uint8Array(length), eraseFirst: true,
      }, capacity)).toThrow(RangeError);
    }
  });

  it('snapshots only the requested bytes of an ordinary write and leaves edge preservation to the writer', () => {
    const bytes = new Uint8Array([11, 22, 33]);
    const plan = planFlash({ kind: 'write', offset: 4095, bytes, eraseFirst: false }, capacity);
    bytes.fill(0);
    expect(plan).toEqual([{ type: 'write', offset: 4095, bytes: new Uint8Array([11, 22, 33]) }]);
  });

  it('requires a complete image for restore and commits the boot sector last', () => {
    const bytes = new Uint8Array(capacity);
    bytes.fill(9, 0, sectorSize);
    expect(() => planFlash({ kind: 'restore', bytes: bytes.subarray(1) }, capacity)).toThrow(RangeError);
    expect(() => planFlash({ kind: 'write', bytes, offset: 0, eraseFirst: false }, capacity)).toThrow(RangeError);
    expect(planFlash({ kind: 'restore', bytes }, capacity)).toEqual([
      { type: 'write', offset: sectorSize, bytes: bytes.subarray(sectorSize) },
      { type: 'write', offset: 0, bytes: bytes.subarray(0, sectorSize) },
    ]);
  });

  it('erases unused bytes on both sides of a partial image without overlapping sectors', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const plan = planFlash({ kind: 'write', offset: 4095, bytes, eraseFirst: true }, capacity);
    const image = new Uint8Array(capacity).fill(255);
    image.set(bytes, 4095);
    expect(plan).toEqual([
      { type: 'write', offset: sectorSize, bytes: image.subarray(sectorSize) },
      { type: 'write', offset: 0, bytes: image.subarray(0, sectorSize) },
    ]);
  });
});
