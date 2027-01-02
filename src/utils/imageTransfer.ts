import type { FilesystemEdit, FilesystemRequest, FilesystemView, LocalImage } from '../services/deviceBackend';
import { rebuildImage } from './imageRebuild';

type Format = FilesystemRequest['expectedFormat'];
export type TransferVolume = { offset: number; format: Format; label: string; size: number };
export type TransferRow = { path: string; target: string; size: number; previous?: number;
  action: 'add' | 'replace' | 'same' | 'blocked' };

export function transferVolumes(image: LocalImage, destination = false): TransferVolume[] {
  if (image.kind !== 'backup' && image.kind !== 'filesystem') return [];
  if (destination && image.kind === 'backup' && image.partial) return [];
  const entries = image.kind === 'filesystem' ? [image.entry] : image.table.entries;
  const volumes: TransferVolume[] = [];
  for (const { type, subtype, offset, size, label, encrypted, readOnly, detectedFilesystem: format } of entries) {
    if (type !== 1 || ![0x81, 0x82, 0x83].includes(subtype) || encrypted || (destination && readOnly) ||
        offset < 0 || !size || offset + size > image.bytes.length ||
        (format !== 'littlefs' && format !== 'spiffs' && format !== 'fatfs')) continue;
    if (image.reader.canReadFilesystem(offset, format)) volumes.push({ offset, size, label, format });
  }
  return volumes;
}

export async function readTransferVolume(image: LocalImage, offset: number, signal: AbortSignal, destination = false) {
  const volume = transferVolumes(image, destination).find(v => v.offset === offset);
  if (!volume || (image.kind !== 'backup' && image.kind !== 'filesystem')) throw Error('Unavailable volume');
  const result = await image.reader.readFilesystem({ expectedFormat: volume.format, offset, signal, onProgress() {} });
  signal.throwIfAborted();
  if (result.status !== 'ok' || (destination && !result.editor)) throw Error('Unreadable volume');
  return result;
}

export function transferUsage({ details: d }: FilesystemView) {
  if ('pageSize' in d) return { capacity: d.totalPages * d.pageSize, used: d.usedPages * d.pageSize };
  if ('fatBits' in d) {
    const unit = d.sectorSize * d.sectorsPerCluster;
    return { capacity: d.clusterCount * unit, used: d.usedClusters * unit };
  }
  return { capacity: d.blockCount * d.blockSize, used: d.usedBlocks * d.blockSize };
}

function equal(a: Uint8Array, b?: Uint8Array) {
  return !!b && a.length === b.length && a.every((value, i) => b[i] === value);
}

function keyFor(view: FilesystemView) {
  return (path: string) => 'fatBits' in view.details ? path.toUpperCase() : path;
}

// FAT stores the original spelling but resolves names case-insensitively.
// Preserve destination spelling, including every existing parent directory.
export function transferRows(source: FilesystemView, dest: FilesystemView): TransferRow[] {
  const key = keyFor(dest);
  const entries = new Map(dest.entries.map(e => [key(e.path), e]));
  const encoded = new TextEncoder();
  return [...source.cachedFiles].map(([path, bytes]): TransferRow => {
    let target = '';
    let blocked = !path.startsWith('/');
    const parts = path.slice(1).split('/');
    for (const [index, name] of parts.entries()) {
      if (!name.trim() || name === '.' || name === '..' || /[\\\p{Cc}\p{Cf}\p{Cs}]/u.test(name) ||
          ('version' in dest.details && encoded.encode(name).length > dest.details.nameMax) ||
          ('fatBits' in dest.details && (name.length > 255 || /[<>:"|?*\uffff]|[. ]$/u.test(name)))) blocked = true;
      target += '/' + name;
      const entry = entries.get(key(target));
      if (entry) {
        if (entry.type !== (index === parts.length - 1 ? 'file' : 'dir')) blocked = true;
        target = entry.path;
      }
    }
    if ('pageSize' in dest.details && encoded.encode(target.slice(1)).length > 31) blocked = true;
    const before = dest.cachedFiles.get(target);
    return { path, target, size: bytes.length, previous: before?.length,
      action: blocked ? 'blocked' : !before ? 'add' : equal(bytes, before) ? 'same' : 'replace' };
  }).sort((a, b) => a.path.localeCompare(b.path));
}

// File content alone is a lower bound. Only the allocator can verify that
// metadata, directory entries and partially occupied blocks also fit.
export function exceedsCapacity(dest: FilesystemView, rows: TransferRow[]) {
  const current = [...dest.cachedFiles.values()].reduce((sum, data) => sum + data.length, 0);
  const payload = rows.reduce((sum, row) => sum + row.size - (row.previous ?? 0), current);
  return payload > transferUsage(dest).capacity;
}

export function planTransfer(source: FilesystemView, dest: FilesystemView, selected: string[]) {
  const key = keyFor(dest);
  const paths = new Set(selected);
  const rows = transferRows(source, dest).filter(row => paths.has(row.path));
  if (!rows.length || rows.length !== selected.length) throw Error('Invalid selection');
  const dirs = new Map(dest.entries.filter(e => e.type === 'dir').map(e => [key(e.path), e.path]));
  const files = new Set<string>();
  const changes: FilesystemEdit[] = [];
  for (const row of rows) {
    if (row.action !== 'add' && row.action !== 'replace') throw Error('Invalid path');
    const parts = row.target.slice(1).split('/');
    const name = parts.pop()!;
    let parent = '';
    for (const part of parts) {
      parent += '/' + part;
      const fold = key(parent);
      if (files.has(fold)) throw Error('File blocks a folder');
      if (!dirs.has(fold)) {
        if (!('pageSize' in dest.details)) changes.push({ kind: 'mkdir', path: parent });
        dirs.set(fold, parent);
      }
      parent = dirs.get(fold)!;
    }
    row.target = parent + '/' + name;
    const fold = key(row.target);
    if (files.has(fold) || dirs.has(fold)) throw Error('Conflicting names');
    files.add(fold);
    changes.push({ kind: 'write', path: row.target, bytes: source.cachedFiles.get(row.path)! });
  }
  if (exceedsCapacity(dest, rows)) throw RangeError('Insufficient capacity');
  return { rows, changes };
}

// Always use a fresh offline editor. Cancelling or revising a preview cannot
// carry files from one selection into the next, or affect an open editor.
export async function previewTransfer(image: LocalImage, offset: number, source: FilesystemView, selected: string[],
  reopen: (file: File) => Promise<LocalImage>, signal: AbortSignal) {
  const dest = await readTransferVolume(image, offset, signal, true);
  const { rows, changes } = planTransfer(source, dest, selected);
  const editor = dest.editor!;
  const next = await editor.stage(changes);
  signal.throwIfAborted();
  const bytes = editor.download();
  const summary = { rows, before: transferUsage(dest), after: transferUsage(next) };
  if (image.kind === 'backup') {
    const result = await rebuildImage(image, [{ offset, bytes }], reopen, signal);
    return { ...summary, ...result };
  }
  if (image.kind !== 'filesystem' || bytes.length !== image.bytes.length) throw Error('Invalid destination');
  const name = image.name.replace(/\.(bin|img)$/i, '') + '-edited.bin';
  const result = await reopen(new File([new Uint8Array(bytes)], name, { type: 'application/octet-stream' }));
  try {
    if (result.kind !== 'filesystem' || result.format !== image.format) throw Error('Invalid copy');
    const view = await readTransferVolume(result, offset, signal);
    if (next.cachedFiles.size !== view.cachedFiles.size) throw Error('Missing files');
    for (const [path, data] of next.cachedFiles) {
      if (!equal(data, view.cachedFiles.get(path))) throw Error('File mismatch');
    }
    return { ...summary, name, bytes };
  } finally {
    if ('reader' in result && result.reader !== image.reader) await result.reader.close();
  }
}
