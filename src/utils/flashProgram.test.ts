import { describe, expect, it } from 'vitest';
import { checkFirmwareTarget, FirmwareTargetError, fitsFlash, flashNumber, maxProgramBytes, planFlash, sectorSize } from './flashProgram';

const capacity = 4 * sectorSize;
const erase = { kind: 'erase', offset: 0, length: sectorSize } as const;

function firmware(chip: number) {
  const bytes = new Uint8Array(1024).subarray(3);
  bytes.set([0xe9, 1]);
  const header = new DataView(bytes.buffer, bytes.byteOffset);
  header.setUint16(12, chip, true);
  header.setUint32(28, 256, true);
  return bytes;
}

describe('ESPStub flash programming', () => {
  const chips = [0, 9, 13, 16];
  const pairs = chips.flatMap(chip => chips.filter(other => other !== chip).map(other => [chip, other]));
  it.each(pairs)('checks an ESP image for chip %i before opening the writer for %i', (chip, other) => {
    const bytes = firmware(chip);
    expect(() => checkFirmwareTarget(bytes, chip)).not.toThrow();
    expect(() => checkFirmwareTarget(bytes, other)).toThrow(FirmwareTargetError);
    // A random magic byte or a partial sector is not enough to infer an image target.
    for (const partial of [bytes.slice(0, 16), bytes.slice(0, 128), new Uint8Array(4096).fill(0xe9)]) {
      expect(() => checkFirmwareTarget(partial, other)).not.toThrow();
    }
  });

  it.each([9, 13, 16])('distinguishes classic and chip %i backups of equal capacity in either direction', chip => {
    for (const [source, destination, header] of [[0, chip, 0x1000], [chip, 0, 0]]) {
      const bytes = new Uint8Array(capacity).fill(0xff);
      bytes.set(firmware(source), header);
      const restore = { kind: 'restore', bytes } as const;
      expect(() => planFlash(restore, capacity, destination)).toThrow(FirmwareTargetError);
      expect(planFlash(restore, capacity, source).at(-1)?.offset).toBe(header);
    }
  });

  it('checks the classic bootloader in direct, unaligned and merged writes before erasing', () => {
    for (const offset of [0, 0xfff, 0x1000]) {
      const bytes = new Uint8Array(0x2000 - offset).fill(0xff);
      bytes.set(firmware(9), 0x1000 - offset);
      for (const eraseFirst of [true, false]) {
        expect(() => planFlash({ kind: 'write', offset, bytes, eraseFirst }, capacity, 0)).toThrow(FirmwareTargetError);
      }
    }
  });

  it('checks application starts while allowing firmware files inside data partitions', () => {
    const entries = [{ type: 0, offset: 0x10000, size: 0x10000 }, { type: 1, offset: 0x20000, size: 0x2000 }];
    const write = { kind: 'write', bytes: firmware(9), eraseFirst: false } as const;
    const plan = (offset: number) => planFlash({ ...write, offset }, 0x30000, 0, entries);
    expect(() => plan(0x10000)).toThrow(FirmwareTargetError);
    expect(() => plan(0x21000)).not.toThrow();
    expect(() => plan(0x21fff)).toThrow(FirmwareTargetError);
    expect(() => planFlash({ ...write, offset: 0x10000 }, 0x30000, 0)).toThrow(FirmwareTargetError);
    expect(() => plan(0x20000)).not.toThrow();
  });

  it.each([true, false])('commits classic ESP32 sector 0x1000 last with eraseFirst=%s', eraseFirst => {
    const expected = new Uint8Array(capacity).fill(0xff);
    const image = firmware(0);
    expected.set(image, 0x1000);
    if (!eraseFirst) expected.fill(0x42, 0, sectorSize);
    const plan = planFlash(eraseFirst
      ? { kind: 'write', offset: 0x1000, bytes: image, eraseFirst }
      : { kind: 'restore', bytes: expected.slice() }, capacity, 0);
    image.fill(0);
    expect(plan).toEqual([
      { type: 'write', offset: 0x2000, bytes: expected.subarray(0x2000) },
      { type: 'write', offset: 0, bytes: expected.subarray(0, 0x1000) },
      { type: 'write', offset: 0x1000, bytes: expected.subarray(0x1000, 0x2000) },
    ]);
  });

  it('requires room for the classic boot sector and never schedules an empty write', () => {
    const restore = (size: number) => planFlash({ kind: 'restore', bytes: new Uint8Array(size) }, size, 0);
    expect(() => restore(sectorSize)).toThrow(RangeError);
    expect(restore(2 * sectorSize).map(operation => operation.offset)).toEqual([0, 0x1000]);
  });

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
      expect(() => planFlash(erase, size, 9)).toThrow(RangeError);
    }
    for (const [offset, length] of [[-1, sectorSize], [1, sectorSize], [0, 0], [0, 4095], [capacity, 4096]]) {
      expect(() => planFlash({ ...erase, offset, length }, capacity, 9)).toThrow(RangeError);
    }
    for (const length of [0, 2]) {
      expect(() => planFlash({
        kind: 'write', offset: capacity - 1, bytes: new Uint8Array(length), eraseFirst: true,
      }, capacity, 9)).toThrow(RangeError);
    }
  });

  it('snapshots only the requested bytes of an ordinary write and leaves edge preservation to the writer', () => {
    const bytes = new Uint8Array([11, 22, 33]);
    const plan = planFlash({ kind: 'write', offset: 4095, bytes, eraseFirst: false }, capacity, 9);
    bytes.fill(0);
    expect(plan).toEqual([{ type: 'write', offset: 4095, bytes: new Uint8Array([11, 22, 33]) }]);
  });

  it('preserves the full address across 16 MiB and enforces the 32 MiB boundary', () => {
    const size = 0x2000000;
    const bytes = Uint8Array.of(1, 2);
    const write = { kind: 'write', bytes, eraseFirst: false } as const;
    for (const offset of [0xffffff, 0x1000000, size - bytes.length]) {
      expect(planFlash({ ...write, offset }, size, 9)).toEqual([{ type: 'write', offset, bytes }]);
    }
    expect(() => planFlash({ ...write, offset: size - 1 }, size, 9)).toThrow(RangeError);
    expect(() => planFlash({ ...write, offset: 0xffffff }, size / 2, 9)).toThrow(RangeError);
    expect(planFlash({ ...erase, length: size }, size, 9)).toEqual([{ type: 'erase', offset: 0, length: size }]);
    expect(planFlash({ ...erase, offset: size - sectorSize }, size, 9)[0].offset).toBe(0x1fff000);
    expect(() => planFlash({ ...erase, offset: size }, size, 9)).toThrow(RangeError);
  });

  it('restores the upper half of a complete 32 MiB backup before the S3 boot header', () => {
    const bytes = new Uint8Array(0x2000000);
    bytes.set(firmware(9));
    bytes.set([7, 8], 0xffffff);
    bytes[bytes.length - 1] = 9;
    expect(() => planFlash({ kind: 'restore', bytes: bytes.subarray(0, 0x1000000) }, bytes.length, 9)).toThrow(RangeError);
    const plan = planFlash({ kind: 'restore', bytes }, bytes.length, 9);
    expect(plan.map(op => op.offset)).toEqual([sectorSize, 0]);
    const data = plan[0];
    if (data.type !== 'write') throw new Error('Expected a write');
    expect(data.bytes.length).toBe(bytes.length - sectorSize);
    expect(data.bytes[0xffffff - sectorSize]).toBe(7);
    expect(data.bytes[0x1000000 - sectorSize]).toBe(8);
    expect(data.bytes.at(-1)).toBe(9);
  });

  it('requires a complete image for restore and commits the boot sector last', () => {
    const bytes = new Uint8Array(capacity);
    bytes.fill(9, 0, sectorSize);
    expect(() => planFlash({ kind: 'restore', bytes: bytes.subarray(1) }, capacity, 9)).toThrow(RangeError);
    expect(() => planFlash({ kind: 'write', bytes, offset: 0, eraseFirst: false }, capacity, 9)).toThrow(RangeError);
    expect(planFlash({ kind: 'restore', bytes }, capacity, 9)).toEqual([
      { type: 'write', offset: sectorSize, bytes: bytes.subarray(sectorSize) },
      { type: 'write', offset: 0, bytes: bytes.subarray(0, sectorSize) },
    ]);
  });

  it('erases unused bytes on both sides of a partial image without overlapping sectors', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const plan = planFlash({ kind: 'write', offset: 4095, bytes, eraseFirst: true }, capacity, 9);
    const image = new Uint8Array(capacity).fill(255);
    image.set(bytes, 4095);
    expect(plan).toEqual([
      { type: 'write', offset: sectorSize, bytes: image.subarray(sectorSize) },
      { type: 'write', offset: 0, bytes: image.subarray(0, sectorSize) },
    ]);
  });
});
