import type { FilesystemRequest, LocalImage, OfflineImage } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { inspectEspBinary } from './espBinary';
import { fitsFlash, sectorSize } from './flashProgram';

export type ImageDraft = { offset: number; bytes: Uint8Array; application?: boolean; source?: string };
type Format = FilesystemRequest['expectedFormat'];
type ReviewRow = {
  draft: ImageDraft;
  entry?: PartitionTableEntry;
  format?: Format;
  changedSectors: number;
  issue?: 'blocked' | 'bounds' | 'unchanged';
};

export function complete(image: OfflineImage) {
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

export function replaceable(entry: PartitionTableEntry) {
  return !!writable(entry) || (entry.type === 0 && !entry.readOnly && !entry.encrypted &&
    (entry.subtype === 0 || entry.subtype >= 0x10 && entry.subtype <= 0x1f) && entry.offset % 0x10000 === 0);
}

async function validateApplication(image: OfflineImage, bytes: Uint8Array, padded: boolean, target: string) {
  const app = await inspectEspBinary(bytes);
  if (!app?.target || app.role !== 'application' || app.integrity !== 'valid' ||
      (!padded && bytes.length !== app.imageBytes) || !bytes.subarray(app.imageBytes).every(b => b === 255) ||
      !app.sizeMiB || app.sizeMiB * 1048576 > image.flashBytes) throw Error('Invalid application');
  if (app.target !== target) throw Error('Target mismatch');
  return app;
}

async function verifiedTarget(image: OfflineImage) {
  const targets = new Set<string>();
  if (image.boot) {
    const boot = await inspectEspBinary(image.bytes.subarray(image.boot.offset, image.table.tableOffset));
    if (boot?.integrity === 'valid' && boot.target && boot.role !== 'application') targets.add(boot.target);
  }
  for (const p of image.table.entries) {
    if (p.type !== 0 || p.encrypted) continue;
    const current = await inspectEspBinary(image.bytes.subarray(p.offset, p.offset + p.size));
    if (current?.integrity === 'valid' && current.role === 'application' && current.target) targets.add(current.target);
  }
  if (targets.size !== 1 || (image.boot && !targets.has(image.boot.target))) throw Error('Target mismatch');
  return [...targets][0];
}

export async function prepareReplacement(image: OfflineImage, offset: number, file: File): Promise<ImageDraft> {
  const entry = image.table.entries.find(p => p.offset === offset);
  if (!complete(image) || !entry || !replaceable(entry) || !file.size || file.size > entry.size) throw Error('Invalid slot');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (entry.type === 0) {
    const app = await validateApplication(image, bytes, false, await verifiedTarget(image));
    const slot = new Uint8Array(entry.size).fill(255);
    slot.set(bytes);
    return { offset, bytes: slot, application: true, source: [app.target, app.project, app.version, file.name].filter(Boolean).join(' · ') };
  }
  if (bytes.length !== entry.size) throw Error('Invalid volume size');
  const expectedFormat = writable(entry);
  if (!expectedFormat) throw Error('Invalid volume');
  // Use the same geometry checks as a staged volume restore (including FAT wear levelling).
  const original = await image.reader.readFilesystem({
    offset, expectedFormat, signal: new AbortController().signal, onProgress() {},
  });
  if (original.status !== 'ok' || !original.editor) throw Error('Unavailable volume');
  await original.editor.stage(bytes);
  return { offset, bytes: original.editor.download(), source: file.name };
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
    if (!replaceable(entry) || !!draft.application !== (entry.type === 0)) return { ...row, issue: 'blocked' };
    const changedSectors = countChanges(image.bytes, draft);
    return { ...row, format, changedSectors, issue: changedSectors ? undefined : 'unchanged' };
  });
  return { valid, rows };
}

export function sameTable(before: OfflineImage['table'], after: OfflineImage['table']) {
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
    const target = rows.some(row => row.draft.application) ? await verifiedTarget(image) : undefined;
    for (const { draft: { offset, application }, entry, format } of rows) {
      signal.throwIfAborted();
      const next = result.table.entries.find(e => e.offset === offset);
      if (application && target && next?.type === 0) {
        await validateApplication(image, result.bytes.subarray(offset, offset + next.size), true, target);
        continue;
      }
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
