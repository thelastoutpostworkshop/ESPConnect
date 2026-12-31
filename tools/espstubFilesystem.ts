import { readFilesystem, validatePaths, type FilesystemInspection } from '../../ESPStub/client/src/filesystem';
import type { FilesystemEdit, FilesystemEditor, FilesystemRequest, FilesystemView } from '../src/services/deviceBackend';
import { sectorSize } from '../src/utils/flashProgram';

type Format = FilesystemRequest['expectedFormat'];
type Write = { type: 'write'; offset: number; bytes: Uint8Array };
export type FilesystemCommit = (original: Uint8Array, writes: Write[], progress: Parameters<FilesystemEditor['save']>[0]) =>
  ReturnType<FilesystemEditor['save']>;

const editors = {
  littlefs: async () => (await import('./espstubLittlefs')).editLittlefs,
  fatfs: async () => (await import('./espstubFatfs')).editFatfs,
  spiffs: async () => (await import('./espstubSpiffs')).editSpiffs,
};

export function filesystemView(volume: Omit<FilesystemInspection, 'status'> & { status: string }, size: number): FilesystemView {
  const { format, status, entries, files, bytesRead, version, littlefs, spiffs, fatfs, fatBits, wearLevelled } = volume;
  const listing = entries.map(entry => ({ ...entry, name: entry.path.slice(entry.path.lastIndexOf('/') + 1) }));
  const cachedFiles = new Map(files.map(file => [file.path, file.bytes]));
  const live = entries.filter(entry => entry.type === 'file');
  if ((status !== 'ok' && status !== 'empty') || bytesRead !== size || cachedFiles.size !== files.length ||
      live.length !== files.length || live.some(entry => cachedFiles.get(entry.path)?.length !== entry.size)) {
    throw new Error('Incomplete filesystem snapshot');
  }
  const view = { entries: listing, cachedFiles };
  if (format === 'spiffs' && spiffs) return { ...view, details: spiffs };
  if (format === 'littlefs' && version && littlefs) return { ...view, details: { version, ...littlefs } };
  if (format === 'fatfs' && fatBits && wearLevelled !== undefined && fatfs) {
    return { ...view, details: { fatBits, wearLevelled, ...fatfs } };
  }
  throw new Error('Missing filesystem details');
}

function sameLayout(a: FilesystemView['details'], b: FilesystemView['details']) {
  if ('version' in a && 'version' in b) return a.version === b.version && a.blockSize === b.blockSize &&
    a.blockCount === b.blockCount && a.nameMax === b.nameMax;
  if ('pageSize' in a && 'pageSize' in b) return a.pageSize === b.pageSize && a.blockSize === b.blockSize &&
    a.blockCount === b.blockCount;
  return 'fatBits' in a && 'fatBits' in b && a.fatBits === b.fatBits && a.sectorSize === b.sectorSize &&
    a.sectorsPerCluster === b.sectorsPerCluster && a.clusterCount === b.clusterCount && a.wearLevelled === b.wearLevelled;
}

function equal(left: Uint8Array, right: Uint8Array) {
  return left.length === right.length && left.every((byte, i) => byte === right[i]);
}

// Verify the intended tree independently of the writer, including every untouched file.
// SPIFFS directories are just inferred prefixes, so compare only its actual files.
function verifyEdit(format: Format, before: FilesystemView, after: FilesystemView, edit: FilesystemEdit) {
  const expected = new Map<string, Uint8Array | null>();
  for (const entry of before.entries) {
    if (entry.type === 'file') expected.set(entry.path, before.cachedFiles.get(entry.path)!);
    else if (format !== 'spiffs') expected.set(entry.path, null);
  }
  if (edit.kind === 'format') expected.clear();
  else if (edit.kind === 'write') expected.set(edit.path, edit.bytes);
  else if (edit.kind === 'mkdir') expected.set(edit.path, null);
  else if (!expected.has(edit.path)) throw new Error('Missing source');
  else if (edit.kind === 'delete') expected.delete(edit.path);
  else {
    if (expected.has(edit.newPath)) throw new Error('Name in use');
    for (const [path, bytes] of [...expected]) {
      if (path !== edit.path && !path.startsWith(edit.path + '/')) continue;
      expected.delete(path);
      expected.set(edit.newPath + path.slice(edit.path.length), bytes);
    }
  }
  for (const entry of after.entries) {
    if (format === 'spiffs' && entry.type === 'dir') continue;
    const original = expected.get(entry.path);
    if (original === undefined || (entry.type === 'dir' ? original !== null :
        !original || !equal(original, after.cachedFiles.get(entry.path)!))) {
      throw new Error('Unexpected filesystem change');
    }
    expected.delete(entry.path);
  }
  if (expected.size) throw new Error('Incomplete filesystem edit');
}

// Keep the physical partition separate from the UI. A failed batch never replaces the last good image.
export function filesystemEditor(format: Format, offset: number, image: Uint8Array, initial: FilesystemView,
  commit: FilesystemCommit): FilesystemEditor {
  const size = image.length;
  if (!size || offset % sectorSize || size % sectorSize) throw new Error('Unaligned filesystem');
  let original = image;
  let current = original;
  let view = initial;
  let writes: Write[] = [];
  let pending = false;

  async function decode(bytes: Uint8Array) {
    if (bytes.length !== size) throw new RangeError('Invalid image size');
    const volume = await readFilesystem(size, async block =>
      bytes.subarray(block * sectorSize, (block + 1) * sectorSize), [], format, true);
    if (volume.format !== format) throw new Error('Wrong filesystem');
    const result = filesystemView(volume, size);
    if (!sameLayout(initial.details, result.details)) throw new Error('Incompatible filesystem');
    return result;
  }

  return {
    size,
    get changedSectors() { return writes.length; },
    backup: () => original.slice(),
    download: () => current.slice(),
    async stage(changes) {
      if (pending) throw new Error('Filesystem busy');
      pending = true;
      try {
        let image = current;
        let result = view;
        if (changes instanceof Uint8Array) {
          image = new Uint8Array(changes);
          result = await decode(image);
        } else {
          const edit = await editors[format]();
          for (const change of changes) {
            if (change.kind !== 'format') validatePaths([change.path]);
            if (change.kind === 'rename') validatePaths([change.path, change.newPath]);
            image = await edit(image.slice(), change);
            const next = await decode(image);
            verifyEdit(format, result, next, change);
            result = next;
          }
        }
        const diff: Write[] = [];
        for (let pos = 0; pos < size; pos += sectorSize) {
          const bytes = image.subarray(pos, pos + sectorSize);
          if (!equal(bytes, original.subarray(pos, pos + sectorSize))) diff.push({ type: 'write', offset: offset + pos, bytes });
        }
        current = image;
        writes = diff;
        view = result;
        return view;
      } finally {
        pending = false;
      }
    },
    async save(progress) {
      if (pending || !writes.length) throw new Error('No pending changes or filesystem busy');
      pending = true;
      try {
        const status = await commit(original, writes, progress);
        if (status === 'saved') {
          original = current;
          writes = [];
        }
        return status;
      } finally {
        pending = false;
      }
    },
  };
}
