import type { ImageSource } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { espHeader, inspect8266, inspectEspBinary, type EspBinary } from './espBinary';
import { imageBootOffset } from './espImageTargets';
import { fitsFlash, flashNumber, sectorSize } from './flashProgram';
import { hex } from './firmware';

export const imageCapacities = [1, 2, 4, 8, 16, 32, 64];
export const MiB = 1024 * 1024;

export interface ImagePart {
  name: string;
  bytes: Uint8Array;
  offset?: string;
  table?: PartitionTableEntry[];
  binary?: EspBinary;
  incomplete?: boolean;
}

type TableParser = (bytes: Uint8Array) => PartitionTableEntry[] | undefined;
const basename = (name: string) => name.split(/[\\/]/).pop()!;

// An imported flash manifest can provide file names and offsets before the files
// themselves arrive. Fill only unambiguous placeholders and retain edited offsets.
export async function addImageParts(current: ImagePart[], inputs: ImageSource[], parseTable: TableParser) {
  const total = current.reduce((sum, part) => sum + part.bytes.length, 0)
    + inputs.reduce((sum, input) => sum + input.file.size, 0);
  if (total > 64 * MiB || inputs.length > 128) throw RangeError('builderUx.limit');
  const parts = current.slice();
  for (const { file, offset } of inputs) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const table = parseTable(bytes);
    const binary = table ? undefined : await inspectEspBinary(bytes) ?? inspect8266(bytes);
    const incomplete = !binary && !!espHeader(bytes);
    const part: ImagePart = { name: file.name, bytes, offset: offset == null ? undefined : hex(offset), table, binary, incomplete };
    const missing = parts.filter(p => current.includes(p) && !p.bytes.length && basename(p.name) === basename(file.name));
    if (bytes.length && missing.length === 1 && offset == null) {
      parts[parts.indexOf(missing[0])] = { ...part, offset: missing[0].offset };
    } else {
      if (parts.length >= 128) throw RangeError('builderUx.limit');
      parts.push(part);
    }
  }
  return parts;
}

function suggestedOffset(part: ImagePart, entries?: PartitionTableEntry[]) {
  if (part.table) return 0x8000;
  const { binary } = part;
  if (binary?.role === 'bootloader') return imageBootOffset(binary.id);
  if (binary?.role === 'application') {
    if (!entries) return 0x10000;
    const apps = entries.filter(p => p.type === 0);
    if (apps.length === 1) return apps[0].offset;
  }
  // A name can suggest a location. It never overrides an explicit offset.
  const stem = basename(part.name).replace(/\.[^.]+$/, '');
  const matches = entries?.filter(p => p.label === stem ||
    (stem === 'boot_app0' && p.type === 1 && p.subtype === 0));
  if (matches?.length === 1) return matches[0].offset;
}

function validTable(entries: PartitionTableEntry[], start: number, capacity: number) {
  let end = start + sectorSize;
  if (!start || !entries.length) return false;
  for (const p of [...entries].sort((a, b) => a.offset - b.offset)) {
    if (!fitsFlash(p.offset, p.size, capacity) || p.offset < end || p.size % sectorSize ||
        p.offset % (p.type === 0 ? 0x10000 : sectorSize)) return false;
    end = p.offset + p.size;
  }
  return true;
}

export function imageLayout(parts: ImagePart[], capacity: number, target?: number) {
  const tables = parts.filter(p => p.table);
  const table = tables[0]?.table;
  const chip = target ?? parts.find(p => p.binary)?.binary?.id;
  const ranges = parts.map(part => {
    const suggestion = suggestedOffset(part, table);
    const input = part.offset ?? (suggestion == null ? '' : hex(suggestion));
    const start = flashNumber(input);
    return { part, input, start, end: start + part.bytes.length };
  });

  const tableOffset = ranges.find(row => row.part.table)?.start;
  const rows = ranges.map(row => {
    const { part, start, end } = row;
    const { bytes, binary } = part;
    const slot = table?.find(p => p.offset <= start && end <= p.offset + p.size);
    function check() {
      if (!bytes.length) return 'builderUx.missing';
      if (!imageCapacities.includes(capacity / MiB) || !fitsFlash(start, bytes.length, capacity)) return 'firmwareUx.range';
      if (start % sectorSize) return 'builderUx.align';
      if (ranges.some(other => other !== row && other.start < end && start < other.end)) return 'firmwareUx.overlap';
      if (part.table) {
        if (tables.length > 1 || bytes.length > sectorSize || !validTable(part.table, start, capacity)) return 'firmwareUx.tableError';
        return;
      }
      if (binary?.id === 0x8266) return 'builderUx.esp32';
      if (part.incomplete || binary?.integrity === 'invalid') return 'binaryUx.invalid';
      if (binary && binary.id !== chip) return 'flashFirmware.programming.targetMismatch';
      if (binary && binary.role !== 'application' && imageBootOffset(binary.id) === start) {
        if (tableOffset != null && end > tableOffset) return 'firmwareUx.boundary';
        return;
      }
      if (binary?.role === 'bootloader') return 'builderUx.boot';
      if (table && !slot) return 'firmwareUx.boundary';
      if (binary && (!start || start % 0x10000 || (slot && (slot.type !== 0 || start !== slot.offset)))) {
        return 'firmwareUx.appOffset';
      }
      if (!binary && slot?.type === 0) return 'builderUx.application';
    }
    return { ...row, slot, issue: check() };
  });
  return { rows, valid: rows.length > 0 && rows.every(row => !row.issue) };
}

export function mergeImage(parts: ImagePart[], capacity: number, target?: number) {
  const layout = imageLayout(parts, capacity, target);
  if (!layout.valid) throw RangeError('Invalid flash layout');
  const output = new Uint8Array(capacity).fill(0xff);
  for (const { part, start } of layout.rows) output.set(part.bytes, start);
  return output;
}
