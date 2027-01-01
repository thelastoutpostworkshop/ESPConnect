import { otaLayout } from '../../ESPStub/client/src/ota';
import type { Partition } from '../../ESPStub/client/src/partitions';
import type { RecordedOta } from '../src/types/app-partitions';
import { readTable } from '../../ESPStub/client/src/partitions';
import { espCrc32 } from '../../ESPStub/client/src/crc32';
import type { OtaSector } from '../src/services/deviceBackend';
import type { PartitionTableEntry } from '../src/types/partitions';

const maxFlash = 64 * 1024 * 1024;
export function parseTable(bytes: Uint8Array): PartitionTableEntry[] | undefined {
  if (bytes[0] !== 0xaa || bytes[1] !== 0x50) return;
  if (bytes.length < 3072 || bytes.length > 4096) return [];
  try { return readTable(bytes.subarray(0, 3072), maxFlash).entries; }
  catch { return []; }
}

const types: Record<string, number> = { app: 0, data: 1 };
const subtypes: Record<string, number> = { factory: 0, test: 32, ota: 0, phy: 1, nvs: 2,
  coredump: 3, nvs_keys: 4, efuse: 5, fat: 129, spiffs: 130, littlefs: 131 };
function number(input: string): number {
  const match = /^(0x[\da-f]+|\d+)([km]?)$/i.exec(input);
  if (!match) throw Error('table');
  return Number(match[1]) * ({ k: 1024, m: 1048576 }[match[2].toLowerCase()] ?? 1);
}

// Unspecified offsets follow a standard 0x8000 partition table.
export function csvLayout(text: string): PartitionTableEntry[] {
  const entries: PartitionTableEntry[] = [];
  let next = 0x9000;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const [label, raw, sub, at, length, flags = '', ...extra] = line.split(',').map(v => v.trim());
    if (!label || !length || !raw || extra.some(Boolean) || entries.length >= 95 ||
        /[\p{Cc}\p{Cf}]/u.test(label) || new TextEncoder().encode(label).length > 16) throw Error('table');
    const type = Object.hasOwn(types, raw) ? types[raw] : number(raw);
    const subtype = /^ota_(?:[0-9]|1[0-5])$/.test(sub) ? 16 + Number(sub.slice(4))
      : Object.hasOwn(subtypes, sub) ? subtypes[sub] : number(sub);
    const alignment = type === 0 ? 65536 : 4096;
    const offset = at ? number(at) : Math.ceil(next / alignment) * alignment;
    const size = number(length);
    if (type > 255 || subtype > 255 || !size || offset % alignment || offset + size > maxFlash ||
        entries.some(e => offset < e.offset + e.size && e.offset < offset + size) ||
        flags.split(':').some(f => !['', 'encrypted', 'readonly'].includes(f))) throw Error('table');
    entries.push({ label, type, subtype, offset, size, encrypted: flags.includes('encrypted'), readOnly: flags.includes('readonly') });
    next = offset + size;
  }
  if (!entries.length) throw Error('table');
  return entries.sort((a, b) => a.offset - b.offset);
}

export function otaSectors(bytes: Uint8Array): OtaSector[] {
  if (bytes.length < 8192) return [];
  return [0, 4096].map(offset => {
    const sector = bytes.subarray(offset, offset + 32);
    const view = new DataView(sector.buffer, sector.byteOffset, 32);
    const state = view.getUint32(24, true);
    return {
      sequence: view.getUint32(0, true),
      state: state === 0xffffffff ? 'undefined' : ['new', 'pending-verify', 'valid', 'invalid', 'aborted'][state] ?? 'unknown',
      checksum: sector.every(b => b === 255) ? 'erased'
        : espCrc32(sector.subarray(0, 4)) === view.getUint32(28, true) ? 'valid' : 'invalid',
    };
  });
}

export function backupOta(entries: Partition[], tableOffset: number, bytes: Uint8Array) {
  const layout = otaLayout(entries, tableOffset, bytes.length);
  const records = typeof layout === 'string' ? [] : otaSectors(bytes.subarray(layout.ranges[0].offset));
  let ota: RecordedOta;
  if (typeof layout === 'string') {
    ota = { status: layout === 'absent' ? 'absent' : 'unavailable' };
  } else {
    const [latest] = records.filter(r => r.checksum === 'valid' && r.sequence > 0 &&
      r.sequence !== 0xffffffff && !['invalid', 'aborted', 'unknown'].includes(r.state))
      .sort((a, b) => b.sequence - a.sequence);
    if (latest) {
      const slot = (latest.sequence - 1) % layout.slots.length;
      ota = { status: 'selected', offset: layout.slots[slot].offset, slotLabel: 'ota_' + slot, sequence: latest.sequence };
    } else ota = { status: 'no-selection' };
  }
  return { records, ota };
}
