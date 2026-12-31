import type { OfflineImage } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';

type Change = 'added' | 'removed' | 'modified' | 'unchanged';
export interface Difference {
  name: string;
  offset: number;
  change: Change;
  files?: { path: string; change: Change }[];
  incomplete?: boolean;
}

function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; ++i) if (a[i] !== b[i]) return false;
  return true;
}

export function compareFiles(a: ReadonlyMap<string, Uint8Array>, b: ReadonlyMap<string, Uint8Array>) {
  return Array.from(new Set([...a.keys(), ...b.keys()])).sort().flatMap(path => {
    const left = a.get(path);
    const right = b.get(path);
    const change: Change = !left ? 'added' : !right ? 'removed' : equal(left, right) ? 'unchanged' : 'modified';
    return change === 'unchanged' ? [] : [{ path, change }];
  });
}

async function files(image: OfflineImage, p: PartitionTableEntry, signal: AbortSignal) {
  const format = p.detectedFilesystem;
  if (format !== 'littlefs' && format !== 'fatfs' && format !== 'spiffs') return;
  const volume = await image.reader.readFilesystem({ offset: p.offset, expectedFormat: format, signal, onProgress() {} });
  if (volume.status === 'ok') return volume.cachedFiles;
}

// Offsets identify physical partitions even when labels repeat. Always compare the
// whole image as well, so a change in padding, a gap or the boot area is visible.
export async function compareBackups(a: OfflineImage, b: OfflineImage, signal: AbortSignal) {
  const rows: Difference[] = [];
  const all = async (image: OfflineImage) =>
    (await image.reader.readFlash({ mode: 'entire', signal, onProgress() {} }))[0];
  const left = await all(a);
  const right = await all(b);
  const region = (bytes: Uint8Array, p: PartitionTableEntry) => bytes.subarray(p.offset, p.offset + p.size);
  const offsets = new Set([...a.table.entries, ...b.table.entries].map(p => p.offset));
  for (const offset of Array.from(offsets).sort((x, y) => x - y)) {
    signal.throwIfAborted();
    const x = a.table.entries.find(p => p.offset === offset);
    const y = b.table.entries.find(p => p.offset === offset);
    if (!x || !y) {
      rows.push({ name: (x ?? y)!.label, offset, change: x ? 'removed' : 'added' });
      continue;
    }
    const name = x.label === y.label ? x.label : x.label + ' → ' + y.label;
    const same = x.type === y.type && x.subtype === y.subtype && x.label === y.label &&
      !!x.encrypted === !!y.encrypted && !!x.readOnly === !!y.readOnly &&
      equal(region(left, x), region(right, y));
    const row: Difference = { name, offset, change: same ? 'unchanged' : 'modified' };
    if (!same && (x.detectedFilesystem || y.detectedFilesystem)) {
      const before = await files(a, x, signal);
      const after = await files(b, y, signal);
      if (before && after) row.files = compareFiles(before, after);
      else row.incomplete = true;
    }
    rows.push(row);
  }
  return { identical: equal(left, right), rows };
}
