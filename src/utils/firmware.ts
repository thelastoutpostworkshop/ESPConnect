import { APP_DESCRIPTOR_LENGTH, APP_DESCRIPTOR_MAGIC, asciiDecoder } from '../constants/app';
import type { PartitionTableEntry } from '../types/partitions';
import { batchRangeIssue, fitsFlash, flashNumber, imageChipId, sectorSize } from './flashProgram';
import { firmwareTarget } from './startupCheck';

type Slot = Pick<PartitionTableEntry, 'type' | 'offset' | 'size'>;
export type FlashLayout = { entries: readonly Slot[]; tableOffset: number };
export type FirmwareSource = { name: string; bytes: Uint8Array };
export const hex = (n: number) => '0x' + n.toString(16).toUpperCase();

function text(source: Uint8Array) {
  const end = source.indexOf(0);
  return asciiDecoder.decode(end < 0 ? source : source.subarray(0, end))
    .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
}

// Legacy application inspection scans the header. For a local image, only
// recognize esp_app_desc_t at the start of the first segment.
export function extractAppDescriptor(buffer: Uint8Array) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  for (let i = 0; i + APP_DESCRIPTOR_LENGTH <= buffer.length; i += 4) {
    if (view.getUint32(i, true) !== APP_DESCRIPTOR_MAGIC) continue;
    const field = (offset: number, length: number) => text(buffer.subarray(i + offset, i + offset + length));
    return {
      version: field(16, 32), projectName: field(48, 32),
      time: field(80, 16), date: field(96, 16), idfVersion: field(112, 32),
    };
  }
  return null;
}

// Read only the geometry needed to place local files. Never probe the device
// or use filenames as evidence of a target chip.
function tableGeometry(bytes: Uint8Array, capacity: number): Slot[] | undefined {
  if (bytes[0] !== 0xaa || bytes[1] !== 0x50) return;
  if (bytes.length > sectorSize || bytes.length % 32) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const entries: Slot[] = [];
  for (let i = 0; i < bytes.length; i += 32) {
    const magic = view.getUint16(i, true);
    if (magic === 0xffff || magic === 0xebeb) break;
    const type = bytes[i + 2];
    const offset = view.getUint32(i + 4, true);
    const size = view.getUint32(i + 8, true);
    if (magic !== 0x50aa || type === 0xff || offset % sectorSize || size % sectorSize ||
        !fitsFlash(offset, size, capacity) || !offset ||
        entries.some(slot => slot.offset < offset + size && slot.offset + slot.size > offset)) return [];
    entries.push({ type, offset, size });
  }
  return entries;
}

export function inspectFirmware(inputs: readonly FirmwareSource[], chipId: number, capacity: number, layout: FlashLayout) {
  const tables = inputs.map(input => tableGeometry(input.bytes, capacity));
  const entries = tables.find(table => table != null) ?? layout.entries;
  const apps = entries.filter(slot => slot.type === 0);
  return inputs.map(({ name, bytes }, index) => {
    const table = tables[index];
    const full = bytes.length === capacity;
    const direct = imageChipId(bytes);
    const padded = direct == null && imageChipId(bytes.subarray(sectorSize)) != null;
    const id = padded ? imageChipId(bytes.subarray(sectorSize)) : direct;
    const descriptor = direct != null && bytes.length >= 32 + APP_DESCRIPTOR_LENGTH &&
      new DataView(bytes.buffer, bytes.byteOffset).getUint32(28, true) >= APP_DESCRIPTOR_LENGTH
      ? extractAppDescriptor(bytes.subarray(32, 32 + APP_DESCRIPTOR_LENGTH)) : null;
    const mismatch = id != null && id !== chipId;
    const target = id != null ? firmwareTarget(id) : undefined;
    const slot = apps.length === 1 && bytes.length <= apps[0].size ? apps[0] : null;
    let suggestion: number | undefined;
    if (!mismatch) {
      if (full || padded) suggestion = 0;
      else if (table?.length) suggestion = layout.tableOffset;
      else if (descriptor) suggestion = slot?.offset;
      else if (target && /(?:^|[._-])bootloader(?:[._-]|$)/i.test(name)) suggestion = target.offset;
    }
    return {
      name: name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' '),
      length: bytes.length, table, descriptor, id, mismatch,
      chip: id == null ? undefined : target?.name ?? hex(id),
      suggestion: suggestion == null ? '' : hex(suggestion),
      offset: suggestion == null ? '' : hex(suggestion),
    };
  });
}

export type FirmwareRow = ReturnType<typeof inspectFirmware>[number];

// Ordinary single raw writes remain available at arbitrary byte offsets. A
// recognized application needs an app slot, except for explicit storage inside
// a data partition (for example an OTA file on a filesystem).
export function singleImageIssue(row: FirmwareRow, offset: number, capacity: number, layout: FlashLayout) {
  if (row.length === capacity || (!row.descriptor && !row.table)) return;
  if (!fitsFlash(offset, row.length, capacity)) return 'range';
  if (layout.entries.some(p => p.type === 1 && offset >= p.offset && offset + row.length <= p.offset + p.size)) return;
  if (row.table) {
    if (!row.table.length || !offset || offset % sectorSize ||
        row.table.some(slot => slot.offset < offset + sectorSize)) return 'tableError';
    return;
  }
  if (row.mismatch) return 'targetMismatch';
  const app = layout.entries.find(slot => slot.type === 0 && slot.offset === offset);
  if (!app && (layout.entries.length || offset < 0x10000 || offset % 0x10000)) return 'appOffset';
  if (app && row.length > app.size) return 'boundary';
}

export function firmwareIssue(rows: readonly FirmwareRow[], capacity: number, layout: FlashLayout) {
  if (rows.some(row => row.mismatch)) return 'targetMismatch';
  const ranges = rows.map(row => ({ offset: flashNumber(row.offset), length: row.length }));
  const issue = batchRangeIssue(ranges, capacity);
  if (issue) return issue;
  const tables = rows.filter(row => row.table);
  const entries = tables[0]?.table ?? layout.entries;
  const tableOffset = tables.length ? flashNumber(tables[0].offset) : layout.tableOffset;
  if (tables.length && (tables.length > 1 || !entries.length || !tableOffset || tableOffset % sectorSize ||
      entries.some(slot => slot.offset < tableOffset + sectorSize))) return 'tableError';
  for (const [i, { offset, length }] of ranges.entries()) {
    const row = rows[i];
    if (row.table) continue;
    const end = offset + length;
    if (offset < tableOffset + sectorSize && end > tableOffset) return 'tableError';
    const overlaps = entries.filter(slot => slot.offset < end && slot.offset + slot.size > offset);
    if (overlaps.some(slot => slot.offset > offset || slot.offset + slot.size < end)) return 'boundary';
    if (row.descriptor && !overlaps.some(slot => slot.type === 0 && slot.offset === offset) &&
        (entries.length || offset < 0x10000 || offset % 0x10000)) return 'appOffset';
  }
}
