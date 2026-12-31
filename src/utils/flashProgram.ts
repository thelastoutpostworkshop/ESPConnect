import type { FlashChange } from '../services/deviceBackend';
import { BOOTLOADER_FLASH_OFFSET as esp32BootOffset, IMAGE_CHIP_ID as ESP32 } from '../services/chipMetadata/esp32';

export const sectorSize = 4096;
// The trial adapter applies the chip and flash ID limits before calling the planner.
export const maxProgramBytes = 0x2000000;

export function flashNumber(input: string | number | null | undefined) {
  const text = String(input ?? '').trim();
  return /^(?:0x[0-9a-f]+|[0-9]+)$/i.test(text) ? Number(text) : NaN;
}

export function fitsFlash(offset: number, length: number, capacity: number) {
  return Number.isSafeInteger(offset) && offset >= 0 && Number.isSafeInteger(length) &&
    length > 0 && length <= capacity - offset;
}

export type FlashSlot = { type: number; offset: number; size: number };

export function insideData(entries: readonly FlashSlot[], offset: number, length: number) {
  return entries.some(slot => slot.type === 1 && offset >= slot.offset && offset + length <= slot.offset + slot.size);
}

export class FirmwareTableError extends Error {}
export class FirmwareTargetError extends Error {}

// Raw flash data does not necessarily contain an ESP image. Only check a
// recognizable bootloader or app header at the beginning of the input.
export function imageChipId(bytes: Uint8Array) {
  if (bytes.length < 32 || bytes[0] !== 0xe9 || bytes[1] < 1 || bytes[1] > 16 || bytes[23] > 1) return;
  const header = new DataView(bytes.buffer, bytes.byteOffset, 32);
  const firstSegment = header.getUint32(28, true);
  if (!firstSegment || firstSegment > bytes.length - 32) return;
  return header.getUint16(12, true);
}

export function checkFirmwareTarget(bytes: Uint8Array, chipId: number) {
  const id = imageChipId(bytes);
  if (id != null && id !== chipId) throw new FirmwareTargetError('Firmware target mismatch');
}

// Even disjoint byte ranges must not cause a second erase of the same sector.
export function batchRangeIssue(ranges: readonly { offset: number; length: number }[], capacity: number) {
  if (ranges.length < 2 || ranges.some(r => !fitsFlash(r.offset, r.length, capacity))) return 'range';
  let next = 0;
  for (const { offset, length } of [...ranges].sort((a, b) => a.offset - b.offset)) {
    if (offset < next) return 'overlap';
    next = Math.ceil((offset + length) / sectorSize) * sectorSize;
  }
}

type Operation =
  | { type: 'write'; offset: number; bytes: Uint8Array }
  | { type: 'erase'; offset: number; length: number };

// Build one non-overlapping batch before the writer opens. ESPStub snapshots and
// verifies every sector, preserving both edges for ordinary unaligned writes.
export function planFlash(
  change: FlashChange,
  capacity: number,
  chipId: number,
  entries: readonly FlashSlot[] = [],
): Operation[] {
  const bootOffset = chipId === ESP32 ? esp32BootOffset : 0;
  const afterBoot = bootOffset + sectorSize;
  if (!Number.isSafeInteger(capacity) || capacity < afterBoot || capacity % sectorSize || capacity > maxProgramBytes) {
    throw new RangeError('Unsupported flash capacity');
  }
  if (change.kind === 'batch') {
    const ranges = change.images.map(({ offset, bytes }) => ({ offset, length: bytes.length }));
    if (batchRangeIssue(ranges, capacity)) throw new RangeError('Invalid batch ranges');
    // Validate every source before importing the writer. Use one identity-checked
    // session, verify each sector, and leave the bootloader until last.
    return [...change.images].sort((a, b) => b.offset - a.offset).flatMap(({ offset, bytes }) => {
      checkFirmwareTarget(bytes, chipId);
      return planFlash({ kind: 'write', bytes, offset, eraseFirst: false }, capacity, chipId, entries);
    });
  }
  const offset = change.kind === 'restore' ? 0 : change.offset;
  const length = change.kind === 'erase' ? change.length : change.bytes.length;
  if (!fitsFlash(offset, length, capacity)) throw new RangeError('Invalid flash range');
  if (change.kind === 'erase') {
    if (offset % sectorSize || length % sectorSize) throw new RangeError('Expected whole sectors');
    return [{ type: 'erase', offset, length }];
  }
  // A merged image or backup can start with an empty sector on classic ESP32.
  // Check both boot positions even when the source and destination chips differ.
  // Data partitions can legitimately contain a firmware image for another chip.
  // Manual offsets can target a blank board with no current layout. The only
  // exception is an ordinary file stored wholly inside a known data partition.
  if (change.kind === 'restore' || change.eraseFirst || !insideData(entries, offset, length)) {
    checkFirmwareTarget(change.bytes, chipId);
  }
  if (offset <= esp32BootOffset && offset + length > esp32BootOffset) {
    checkFirmwareTarget(change.bytes.subarray(esp32BootOffset - offset), chipId);
  }

  if (change.kind === 'write' && !change.eraseFirst) {
    if (length === capacity) throw new RangeError('A full image requires a restore');
    return [{ type: 'write', offset, bytes: new Uint8Array(change.bytes) }];
  }

  // Erase-first means even the unused bytes of the two edge sectors must be FF.
  // The writer skips programming blank sectors and still verifies the erase.
  let image: Uint8Array;
  if (change.kind === 'write' && change.eraseFirst) {
    image = new Uint8Array(capacity).fill(0xff);
    image.set(change.bytes, offset);
  } else if (change.kind === 'restore' && length === capacity) {
    image = new Uint8Array(change.bytes);
  } else {
    throw new RangeError('Expected a complete flash backup');
  }
  // On a blank device, install the boot header only after the rest of the image verifies.
  const batch: Operation[] = [];
  if (capacity > afterBoot) batch.push({ type: 'write', offset: afterBoot, bytes: image.subarray(afterBoot) });
  if (bootOffset > 0) batch.push({ type: 'write', offset: 0, bytes: image.subarray(0, bootOffset) });
  batch.push({ type: 'write', offset: bootOffset, bytes: image.subarray(bootOffset, afterBoot) });
  return batch;
}
