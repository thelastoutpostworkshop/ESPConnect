import type { LocalImage, OfflineImage } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { imageChipId } from './flashProgram';
import { complete, sameTable } from './imageRebuild';

function category({ type, subtype }: PartitionTableEntry) {
  if (type === 1) {
    if (subtype === 2) return 'nvs';
    if (subtype === 3) return 'crash';
    if (subtype === 4) return 'keys';
    if ([0x81, 0x82, 0x83].includes(subtype)) return 'volume';
    // Keep OTA selection, PHY initialization and eFuse emulation intact.
    if (subtype >= 6) return 'custom';
  }
  if (type >= 0x40 && type <= 0xfe) return 'custom';
}

function blank(data: Uint8Array) {
  for (let i = 0; i < data.length; i++) if (data[i] !== 0xff) return false;
  return true;
}

export function sharingRows(image: OfflineImage) {
  if (!complete(image)) return [];
  return [...image.table.entries].sort((a, b) => a.offset - b.offset).map(entry => {
    const { offset, size } = entry;
    const kind = category(entry);
    const data = image.bytes.subarray(offset, offset + size);
    const empty = !!kind && blank(data);
    // A custom partition can hold another binary. Never rely on its label.
    const eligible = !!kind && !entry.encrypted && !entry.readOnly && !empty && imageChipId(data) == null;
    return { entry, kind, eligible, empty };
  });
}

// Verify the reopened bytes, including the entire boot area, layout, gaps,
// unselected partitions and final padding. Never use a source filename here.
export async function sharingCopy(image: OfflineImage, offsets: readonly number[],
  reopen: (file: File) => Promise<LocalImage>, signal: AbortSignal) {
  signal.throwIfAborted();
  const selected = new Set(offsets);
  const rows = sharingRows(image).filter(row => row.eligible && selected.has(row.entry.offset));
  if (!rows.length || rows.length !== offsets.length) throw Error('Invalid sharing selection');
  const name = 'espconnect-copy.bin';
  const bytes = new Uint8Array(image.bytes);
  for (const { entry: { offset, size } } of rows) bytes.fill(0xff, offset, offset + size);
  const result = await reopen(new File([bytes], name, { type: 'application/octet-stream' }));
  try {
    signal.throwIfAborted();
    if (result.kind !== 'backup' || !complete(result) || result.bytes.length !== image.bytes.length ||
        !sameTable(image.table, result.table)) throw Error('Incorrect copy layout');
    let cursor = 0;
    function check(end: number, removed: boolean) {
      for (; cursor < end; cursor++) {
        const expected = removed ? 0xff : image.bytes[cursor];
        if (result.bytes[cursor] !== expected || bytes[cursor] !== expected) throw Error('Incorrect copy contents');
      }
    }
    for (const { entry: { offset, size } } of rows) {
      check(offset, false);
      check(offset + size, true);
    }
    check(bytes.length, false);
    return { name, bytes };
  } finally {
    if ('reader' in result && result.reader !== image.reader) await result.reader.close();
  }
}
