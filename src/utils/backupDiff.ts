import type { InspectionReader, LocalImage, OfflineImage } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { espHeader } from './espBinary';
import { hex } from './firmware';

type Change = 'added' | 'removed' | 'modified' | 'unchanged';
type PathChange = { path: string; change: Change };
type Field = { label: string; before: string; after: string };
type NvsKey = { namespace: string; key: string; type: string; value?: unknown };
type Executable = Extract<LocalImage, { kind: 'executable' }>;
export interface BoardLayout {
  entries: PartitionTableEntry[];
  target?: string;
  flashBytes?: number;
  flashReadLimit?: number;
  busy?: boolean;
  readFlash?: InspectionReader['readFlash'];
}

export interface Difference {
  name: string;
  offset: number;
  change: Change;
  fields?: Field[];
  files?: PathChange[];
  keys?: PathChange[];
  incomplete?: boolean;
  contents?: 'same' | 'different' | 'skipped';
}

export interface ImageComparison {
  identical?: boolean;
  fields: Field[];
  rows: Difference[];
  outside?: number;
  board?: boolean;
  readBytes?: number;
}

// Keep free-form labels, descriptor strings, key names and paths out of reports.
export function comparisonReport(result: ImageComparison) {
  const fields = (items?: Field[]) => items?.map(({ label, before, after }) => {
    if (label.startsWith('apps.details.') && label !== 'apps.details.entry' && label !== 'apps.details.segments') {
      return { label, changed: before !== after };
    }
    return { label, before, after };
  });
  const counts = (items?: PathChange[]) => items && {
    added: items.filter(i => i.change === 'added').length,
    removed: items.filter(i => i.change === 'removed').length,
    modified: items.filter(i => i.change === 'modified').length,
  };
  return {
    board: result.board, identical: result.identical, readBytes: result.readBytes,
    outside: result.outside, fields: fields(result.fields),
    rows: result.rows.map(row => ({
      offset: row.offset, change: row.change, contents: row.contents, incomplete: row.incomplete,
      fields: fields(row.fields), files: counts(row.files), keys: counts(row.keys),
    })),
  };
}

function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; ++i) if (a[i] !== b[i]) return false;
  return true;
}

function field(label: string, before?: string | null, after?: string | null): Field {
  return { label, before: before || '—', after: after || '—' };
}

const size = (n?: number) => n == null ? undefined : n + ' B';

export function compareFiles(a: ReadonlyMap<string, Uint8Array>, b: ReadonlyMap<string, Uint8Array>) {
  return Array.from(new Set([...a.keys(), ...b.keys()])).sort().flatMap(path => {
    const left = a.get(path);
    const right = b.get(path);
    const change: Change = !left ? 'added' : !right ? 'removed' : equal(left, right) ? 'unchanged' : 'modified';
    return change === 'unchanged' ? [] : [{ path, change }];
  });
}

// Never retain or display values in the result. Compare the complete decoded
// data, since long strings and blobs may share an identical preview.
export function compareKeys(a: NvsKey[], b: NvsKey[]): PathChange[] {
  const index = (items: NvsKey[]) => new Map(items.map(item => [JSON.stringify([item.namespace, item.key]), item]));
  const left = index(a);
  const right = index(b);
  const changes: PathChange[] = [];
  for (const id of Array.from(new Set([...left.keys(), ...right.keys()])).sort()) {
    const x = left.get(id);
    const y = right.get(id);
    const entry = (x ?? y)!;
    if (x && y && x.type === y.type && (x.value instanceof Uint8Array && y.value instanceof Uint8Array
      ? equal(x.value, y.value) : Object.is(x.value, y.value))) continue;
    changes.push({ path: entry.namespace + ' / ' + entry.key, change: !x ? 'added' : !y ? 'removed' : 'modified' });
  }
  return changes;
}

async function files(reader: OfflineImage['reader'], p: PartitionTableEntry, signal: AbortSignal) {
  const format = p.detectedFilesystem;
  if (format !== 'littlefs' && format !== 'fatfs' && format !== 'spiffs') return;
  const volume = await reader.readFilesystem({ offset: p.offset, expectedFormat: format, signal, onProgress() {} });
  signal.throwIfAborted();
  if (volume.status === 'ok') return volume.cachedFiles;
}

function partition(x?: PartitionTableEntry, y?: PartitionTableEntry): Difference {
  const flags = (p: PartitionTableEntry) => hex(Number(!!p.encrypted) + 2 * Number(!!p.readOnly));
  const fields = [
    field('partitions.table.offset', x && hex(x.offset), y && hex(y.offset)),
    field('partitions.table.size', size(x?.size), size(y?.size)),
    field('partitions.table.type', x && hex(x.type), y && hex(y.type)),
    field('partitions.table.subtype', x && hex(x.subtype), y && hex(y.subtype)),
    field('compareUx.flags', x && flags(x), y && flags(y)),
  ].filter(f => f.before !== f.after);
  const p = (x ?? y)!;
  const renamed = x && y && x.label !== y.label;
  return {
    name: renamed ? x.label + ' → ' + y.label : p.label, offset: p.offset, fields,
    change: !x ? 'added' : !y ? 'removed' : (renamed || fields.length) ? 'modified' : 'unchanged',
  };
}

export function compareLayouts(a: PartitionTableEntry[], b: PartitionTableEntry[]) {
  // Pair unique labels first, even when two partitions swapped addresses.
  // Repeated or renamed labels fall back to the physical offset.
  const remaining = new Set(b);
  const matches = new Map<PartitionTableEntry, PartitionTableEntry>();
  for (const x of a) {
    if (!x.label || a.filter(p => p.label === x.label).length !== 1) continue;
    const candidates = b.filter(p => p.label === x.label);
    if (candidates.length !== 1) continue;
    remaining.delete(candidates[0]);
    matches.set(x, candidates[0]);
  }
  const rows = a.map(x => {
    const y = matches.get(x) ?? b.find(p => remaining.has(p) && p.offset === x.offset);
    if (y) remaining.delete(y);
    return partition(x, y);
  });
  for (const y of remaining) rows.push(partition(undefined, y));
  return rows.sort((x, y) => x.offset - y.offset);
}

function executable(a: Executable, b: Executable, result: ImageComparison) {
  const x = a.binary;
  const y = b.binary;
  result.fields.push(
    field('compareUx.target', x.target ?? hex(x.id), y.target ?? hex(y.id)),
    field('apps.details.project', x.project, y.project),
    field('apps.details.version', x.version, y.version),
    field('apps.details.built', x.built, y.built),
    field('apps.details.core', x.idf, y.idf),
    field('apps.details.entry', hex(x.entry), hex(y.entry)),
    field('binaryUx.flashMode', x.mode, y.mode),
    field('binaryUx.frequency', x.frequency ? x.frequency + ' MHz' : '', y.frequency ? y.frequency + ' MHz' : ''),
    field('binaryUx.flashSize', x.sizeMiB ? x.sizeMiB + ' MiB' : '', y.sizeMiB ? y.sizeMiB + ' MiB' : ''),
    field('apps.details.segments', String(x.count), String(y.count)),
  );
  for (let i = 0; i < Math.max(x.count, y.count); i++) {
    const left = x.segments[i];
    const right = y.segments[i];
    const fields = [
      field('binaryUx.address', left && hex(left.address), right && hex(right.address)),
      field('binaryUx.fileOffset', left && hex(left.offset), right && hex(right.offset)),
      field('partitions.table.size', size(left?.length), size(right?.length)),
    ];
    const same = left && right && fields.every(item => item.before === item.after) &&
      equal(a.bytes.subarray(left.offset, left.offset + left.length), b.bytes.subarray(right.offset, right.offset + right.length));
    result.rows.push({
      name: '#' + i, offset: (left ?? right).offset, fields,
      change: !left ? 'added' : !right ? 'removed' : same ? 'unchanged' : 'modified',
    });
  }
}

function partial(image: OfflineImage) {
  return image.partial || image.table.entries.some(p => p.offset + p.size > image.bytes.length);
}

function target(image: OfflineImage) {
  if (image.boot) return image.boot.target;
  for (const p of image.table.entries) {
    if (p.type !== 0 || p.encrypted) continue;
    const header = espHeader(image.bytes.subarray(p.offset, p.offset + p.size));
    if (header?.target) return header.target;
  }
}

// Only count bytes outside the union of both layouts, including the boot area,
// partition table, gaps and any extra tail beyond the smaller file.
function outsideChanges(a: OfflineImage, b: OfflineImage) {
  const entries = [...a.table.entries, ...b.table.entries].sort((x, y) => x.offset - y.offset);
  let changed = 0;
  let offset = 0;
  const countTo = (end: number) => {
    for (; offset < end; ++offset) if (a.bytes[offset] !== b.bytes[offset]) changed++;
  };
  for (const p of entries) {
    countTo(p.offset);
    offset = Math.max(offset, p.offset + p.size);
  }
  countTo(Math.max(a.bytes.length, b.bytes.length));
  return changed;
}

// Offset pairing is intentional for full backups. A layout edit and a content
// change can be detected independently even when labels repeat.
export async function compareBackups(a: OfflineImage, b: OfflineImage, signal: AbortSignal): Promise<ImageComparison> {
  signal.throwIfAborted();
  if (partial(a) || partial(b)) throw Error('incomplete');
  const rows: Difference[] = [];
  const [before, after] = await Promise.all([a.reader.readApplications(), b.reader.readApplications()]);
  signal.throwIfAborted();
  const offsets = new Set([...a.table.entries, ...b.table.entries].map(p => p.offset));
  for (const offset of Array.from(offsets).sort((x, y) => x - y)) {
    signal.throwIfAborted();
    const x = a.table.entries.find(p => p.offset === offset);
    const y = b.table.entries.find(p => p.offset === offset);
    const row = partition(x, y);
    rows.push(row);
    if (!x || !y) continue;
    const same = equal(a.bytes.subarray(offset, offset + x.size), b.bytes.subarray(offset, offset + y.size));
    if (!same) row.change = 'modified';
    if (row.change === 'unchanged') continue;
    if (x.encrypted || y.encrypted) continue;
    if (x.type === 0 && y.type === 0) {
      const oldApp = before.apps.find(app => app.offset === offset);
      const newApp = after.apps.find(app => app.offset === offset);
      row.fields?.push(field('apps.details.version', oldApp?.version, newApp?.version));
    } else if (x.type === 1 && y.type === 1 && x.subtype === 2 && y.subtype === 2) {
      const oldKeys = a.readNvsKeys?.(offset);
      const newKeys = b.readNvsKeys?.(offset);
      if (oldKeys && newKeys) row.keys = compareKeys(oldKeys, newKeys);
      else row.incomplete = true;
    } else if (x.detectedFilesystem || y.detectedFilesystem) {
      const oldFiles = await files(a.reader, x, signal);
      const newFiles = await files(b.reader, y, signal);
      if (oldFiles && newFiles) row.files = compareFiles(oldFiles, newFiles);
      else row.incomplete = true;
    }
  }
  return {
    identical: equal(a.bytes, b.bytes), rows, outside: outsideChanges(a, b),
    fields: [
      field('partitions.table.size', size(a.bytes.length), size(b.bytes.length)),
      field('compareUx.target', target(a), target(b)),
      field('firmwareUx.table', hex(a.table.tableOffset), hex(b.table.tableOffset)),
    ],
  };
}

// Comparing the cached layout alone must never open a port.
export function compareBoard(image: LocalImage, board: BoardLayout): ImageComparison {
  if (image.kind !== 'backup' || partial(image)) throw Error('board');
  return {
    board: true,
    fields: [
      field('compareUx.target', target(image), board.target),
      field('compareUx.capacity', size(image.bytes.length), size(board.flashBytes)),
    ],
    rows: compareLayouts(image.table.entries, board.entries),
  };
}

export async function compareInstalled(image: LocalImage, board: BoardLayout, signal: AbortSignal,
  progress: (percentage: number) => void): Promise<ImageComparison> {
  signal.throwIfAborted();
  const result = compareBoard(image, board);
  if (!board.readFlash || board.busy || image.kind !== 'backup') throw Error('read');
  const limit = Math.min(board.flashReadLimit ?? 0x1000000, board.flashBytes ?? Infinity);
  const ranges: { offset: number; length: number }[] = [];
  const rows: Difference[] = [];
  let total = 0;
  // Only read whole, unencrypted partitions with identical layout metadata.
  // Derive every address from the connected board's own table.
  for (const row of result.rows) {
    row.contents = 'skipped';
    if (row.change !== 'unchanged') continue;
    const p = board.entries.find(item => item.offset === row.offset);
    if (!p || p.encrypted || !Number.isSafeInteger(p.offset) || !Number.isSafeInteger(p.size) ||
        p.offset < 0 || p.size <= 0 || p.offset + p.size > limit || total + p.size > 0x1000000) continue;
    ranges.push({ offset: p.offset, length: p.size });
    rows.push(row);
    total += p.size;
  }
  if (!ranges.length) throw Error('noMatches');
  const chunks = await board.readFlash({
    mode: 'regions', ranges, fromTable: true, signal,
    onProgress: ({ rangeIndex, bytesRead }) => {
      const done = ranges.slice(0, rangeIndex).reduce((n, r) => n + r.length, 0);
      progress(Math.min(100, 100 * (done + bytesRead) / total));
    },
  });
  signal.throwIfAborted();
  ranges.forEach(({ offset, length }, index) => {
    if (chunks[index]?.length !== length) throw Error('read');
    const row = rows[index];
    const same = equal(image.bytes.subarray(offset, offset + length), chunks[index]);
    row.contents = same ? 'same' : 'different';
    if (!same) row.change = 'modified';
  });
  result.readBytes = total;
  return result;
}

export async function compareImages(a: LocalImage, b: LocalImage, signal: AbortSignal): Promise<ImageComparison> {
  signal.throwIfAborted();
  if (a.kind === 'backup' && b.kind === 'backup') return compareBackups(a, b, signal);
  const result: ImageComparison = {
    identical: equal(a.bytes, b.bytes), rows: [],
    fields: [field('partitions.table.size', size(a.bytes.length), size(b.bytes.length))],
  };
  if (a.kind === 'executable' && b.kind === 'executable') {
    executable(a, b, result);
  } else if (a.kind === 'table' && b.kind === 'table') {
    result.rows = compareLayouts(a.entries, b.entries);
  } else if (a.kind === 'filesystem' && b.kind === 'filesystem') {
    const before = await files(a.reader, a.entry, signal);
    const after = await files(b.reader, b.entry, signal);
    if (!before || !after) throw Error('incomplete');
    result.rows.push({
      offset: 0, name: a.format === b.format ? a.format : a.format + ' → ' + b.format,
      change: result.identical ? 'unchanged' : 'modified', files: compareFiles(before, after),
    });
  } else if (a.kind === 'nvs' && b.kind === 'nvs') {
    if (!a.nvsKeys || !b.nvsKeys) throw Error('incomplete');
    result.rows.push({
      offset: 0, name: 'NVS', change: result.identical ? 'unchanged' : 'modified', keys: compareKeys(a.nvsKeys, b.nvsKeys),
    });
  } else {
    throw Error('unsupported');
  }
  return result;
}
