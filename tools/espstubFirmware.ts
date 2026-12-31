import { readTable } from '../../ESPStub/client/src/partitions';
import { tableLength } from '../../ESPStub/client/src/discovery';
import type { FlashChange } from '../src/services/deviceBackend';
import { FirmwareTableError, insideData, sectorSize, type FlashSlot } from '../src/utils/flashProgram';

// Partial-sector writes retain untouched bytes. Never combine a truncated
// partition table with entries or a checksum left over from a previous layout.
export function partitionImage(bytes: Uint8Array, capacity: number) {
  if (bytes[0] !== 0xaa || bytes[1] !== 0x50) return;
  if (bytes.length !== tableLength && bytes.length !== sectorSize) return [];
  try {
    const { entries } = readTable(bytes.subarray(0, tableLength), capacity);
    if (entries.some(p => p.type === 0xff || p.offset % sectorSize || p.size % sectorSize || !p.offset)) return [];
    return entries;
  } catch {
    return [];
  }
}

export function validatePartitionImages(change: FlashChange, capacity: number, entries: readonly FlashSlot[]) {
  if (change.kind === 'restore' || change.kind === 'erase') return;
  const batch = change.kind === 'batch';
  let seen = false;
  for (const { offset, bytes } of batch ? change.images : [change]) {
    if (!batch && insideData(entries, offset, bytes.length)) continue;
    const table = partitionImage(bytes, capacity);
    if (!table) continue;
    if (seen || !table.length || !offset || offset % sectorSize || table.some(p => p.offset < offset + sectorSize)) {
      throw new FirmwareTableError('Invalid partition image');
    }
    seen = true;
  }
}
