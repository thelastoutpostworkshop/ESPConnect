import type { FilesystemRequest, LocalImage, OfflineImage } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { fitsFlash, sectorSize } from './flashProgram';

export type ImageDraft = { offset: number; bytes: Uint8Array };
type Format = FilesystemRequest['expectedFormat'];
type ReviewRow = {
  draft: ImageDraft;
  entry?: PartitionTableEntry;
  format?: Format;
  changedSectors: number;
  issue?: 'blocked' | 'bounds' | 'unchanged';
};

function complete(image: OfflineImage) {
  const { tableOffset, entries } = image.table;
  const length = image.bytes.length;
  if (image.partial || length !== image.flashBytes || length % sectorSize || !entries.length ||
      tableOffset % sectorSize || !fitsFlash(tableOffset, sectorSize, length)) return false;
  let end = tableOffset + sectorSize;
  for (const { offset, size } of [...entries].sort((a, b) => a.offset - b.offset)) {
    if (!fitsFlash(offset, size, length) || offset < end || offset % sectorSize || size % sectorSize) return false;
    end = offset + size;
  }
  return true;
}

function writable(entry: PartitionTableEntry) {
  if (entry.type !== 1 || ![0x81, 0x82, 0x83].includes(entry.subtype) || entry.encrypted || entry.readOnly) return;
  const format = entry.detectedFilesystem;
  if (format === 'fatfs' || format === 'littlefs' || format === 'spiffs') return format;
}

function countChanges(source: Uint8Array, { bytes, offset }: ImageDraft) {
  let changed = 0;
  for (let start = 0; start < bytes.length; start += sectorSize) {
    for (let i = start; i < start + sectorSize; i++) {
      if (bytes[i] !== source[offset + i]) {
        changed++;
        break;
      }
    }
  }
  return changed;
}

export function reviewDrafts(image: OfflineImage, drafts: readonly ImageDraft[]) {
  const valid = complete(image);
  const rows = drafts.map((draft): ReviewRow => {
    const entry = image.table.entries.find(e => e.offset === draft.offset);
    const row = { draft, entry, changedSectors: 0 };
    if (!valid || !entry || draft.bytes.length !== entry.size ||
        drafts.filter(d => d.offset === draft.offset).length !== 1) return { ...row, issue: 'bounds' };
    const format = writable(entry);
    if (!format) return { ...row, issue: 'blocked' };
    const changedSectors = countChanges(image.bytes, draft);
    return { ...row, format, changedSectors, issue: changedSectors ? undefined : 'unchanged' };
  });
  return { valid, rows };
}

function sameTable(before: OfflineImage['table'], after: OfflineImage['table']) {
  return before.checksum === after.checksum && before.tableOffset === after.tableOffset &&
    before.entries.length === after.entries.length && before.entries.every((entry, i) => {
      const next = after.entries[i];
      return entry.offset === next.offset && entry.size === next.size &&
        entry.label === next.label && entry.type === next.type && entry.subtype === next.subtype &&
        !!entry.encrypted === !!next.encrypted && !!entry.readOnly === !!next.readOnly;
    });
}

// Check the reopened bytes against each source directly. This includes the boot
// area, unselected partitions, all gaps between entries and any trailing padding.
function verifyContents(bytes: Uint8Array, original: Uint8Array, selected: readonly ImageDraft[]) {
  let cursor = 0;
  function check(end: number, source: Uint8Array, base = 0) {
    for (; cursor < end; cursor++) {
      if (bytes[cursor] !== source[cursor - base]) throw Error('Rebuilt image differs from source');
    }
  }
  for (const { offset, bytes } of [...selected].sort((a, b) => a.offset - b.offset)) {
    check(offset, original);
    check(offset + bytes.length, bytes, offset);
  }
  check(original.length, original);
}

export async function rebuildImage(
  image: OfflineImage, selected: readonly ImageDraft[], reopen: (file: File) => Promise<LocalImage>,
  signal = new AbortController().signal,
) {
  signal.throwIfAborted();
  const { valid, rows } = reviewDrafts(image, selected);
  if (!valid || !rows.length || rows.some(row => row.issue)) throw Error('Invalid partition selection');
  const copy = new Uint8Array(image.bytes);
  for (const draft of selected) copy.set(draft.bytes, draft.offset);
  const name = image.name.replace(/\.(bin|img)$/i, '') + '-edited.bin';
  const result = await reopen(new File([copy], name, { type: 'application/octet-stream' }));
  try {
    if (result.kind !== 'backup' || result.flashBytes !== image.flashBytes || !complete(result) ||
        !sameTable(image.table, result.table)) throw Error('Invalid rebuilt layout');
    for (const { draft: { offset }, entry, format } of rows) {
      signal.throwIfAborted();
      const next = result.table.entries.find(e => e.offset === offset);
      if (!next || !format || writable(next) !== format ||
          next.diskVersion !== entry?.diskVersion || next.fatBits !== entry?.fatBits) throw Error('Filesystem changed');
      const volume = await result.reader.readFilesystem({ offset, expectedFormat: format, signal, onProgress() {} });
      if (volume.status !== 'ok') throw Error('Unreadable filesystem');
    }
    signal.throwIfAborted();
    verifyContents(result.bytes, image.bytes, selected);
    return { name, bytes: copy };
  } finally {
    if ('reader' in result && result.reader !== image.reader) await result.reader.close();
  }
}
