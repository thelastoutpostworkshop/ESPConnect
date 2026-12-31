import type { FilesystemEdit, FilesystemView } from '../services/deviceBackend';

export type ImageChange = 'format' | 'restore' | 'metadata';
export type PendingChange =
  | { kind: ImageChange; path: null }
  | { kind: 'added' | 'removed' | 'modified'; path: string; directory: boolean; blocked: boolean };

type Snapshot = Map<string, Uint8Array | null>;

// Only real directories participate in diffs. SPIFFS folders are inferred from file names.
export function filesystemSnapshot(view: FilesystemView): Snapshot {
  const snapshot: Snapshot = new Map(view.cachedFiles);
  if (!('pageSize' in view.details)) {
    for (const item of view.entries) {
      if (item.type === 'dir') snapshot.set(item.path, null);
    }
  }
  return snapshot;
}

// Compare the whole tree, including equal-length overwrites and files outside the current directory.
export function filesystemChanges(original: Snapshot, staged: Snapshot, image?: ImageChange): PendingChange[] {
  const changes: PendingChange[] = [];
  if (image) changes.push({ kind: image, path: null });
  const parents = new Set([...staged.keys()].map(path => path.slice(0, path.lastIndexOf('/'))));
  for (const [path, before] of original) {
    const after = staged.get(path);
    if (before === after || (before && after && before.length === after.length &&
        before.every((value, i) => value === after[i]))) continue;
    changes.push({
      kind: after === undefined ? 'removed' : 'modified', path, directory: before === null,
      blocked: after === null && parents.has(path),
    });
  }
  for (const [path, value] of staged) {
    if (!original.has(path)) {
      changes.push({ kind: 'added', path, directory: value === null, blocked: value === null && parents.has(path) });
    }
  }
  // Callers use this only for dirty images. A write followed by deletion can still change allocation metadata.
  return changes.length ? changes : [{ kind: 'metadata', path: null }];
}

// The editor verifies every step and accepts the batch atomically, so a full volume or invalid
// name cannot leave a partially reverted draft. Recreate missing ancestors after directory removal.
export function undoFile(original: Snapshot, staged: Snapshot, path: string): FilesystemEdit[] {
  const changes: FilesystemEdit[] = [];
  const before = original.get(path);
  const after = staged.get(path);
  if (after !== undefined && (before === undefined || (before === null) !== (after === null))) {
    changes.push({ kind: 'delete', path });
  }
  if (before !== undefined) {
    for (let end = path.indexOf('/', 1); end !== -1; end = path.indexOf('/', end + 1)) {
      const parent = path.slice(0, end);
      if (original.get(parent) === null && !staged.has(parent)) changes.push({ kind: 'mkdir', path: parent });
    }
    changes.push(before === null ? { kind: 'mkdir', path } : { kind: 'write', path, bytes: before });
  }
  return changes;
}
