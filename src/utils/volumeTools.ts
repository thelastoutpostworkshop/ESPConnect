import type { FilesystemEdit, FilesystemRequest } from '../services/deviceBackend';
import type { LittlefsEntry } from '../types/littlefs';
import { maxTextSize } from './filesystemTools';

type Format = FilesystemRequest['expectedFormat'];
export type VolumeOperation = { folder: string; name: string } & (
  | { kind: 'newFile'; text: string }
  | { kind: 'copy' | 'move'; source: string }
);

export function destinationPath(folder: string, name: string) {
  return (folder === '/' ? '' : folder) + '/' + name;
}

// Always use paths from the current snapshot for the source and destination folder.
// FAT directory lookup is case insensitive but the snapshot preserves its spelling.
export function destinationIssue(entries: LittlefsEntry[], format: Format, folder: string, name: string, source?: string) {
  if (!name.trim() || name === '.' || name === '..' || /[\\/\p{Cc}\p{Cf}\p{Cs}]/u.test(name)) return 'invalidName';
  if (format === 'fatfs' && (name.length > 255 || /[<>:"|?*\uffff]|[. ]$/u.test(name))) return 'invalidName';
  if (folder !== '/' && !entries.some(entry => entry.type === 'dir' && entry.path === folder)) return 'invalidFolder';
  if (source !== undefined && (!entries.some(entry => entry.path === source) ||
      folder === source || folder.startsWith(source + '/'))) return 'invalidFolder';
  const key = (path: string) => format === 'fatfs' ? path.toUpperCase() : path;
  const target = key(destinationPath(folder, name));
  if (entries.some(entry => key(entry.path) === target)) return 'exists';
}

// Stage the whole operation as a single verified batch. An out-of-space error or
// an unsupported filename anywhere in the subtree leaves the draft untouched.
export function planVolumeOperation(entries: LittlefsEntry[], files: ReadonlyMap<string, Uint8Array>,
  format: Format, operation: VolumeOperation): FilesystemEdit[] {
  const { folder, name } = operation;
  const target = destinationPath(folder, name);
  const issue = destinationIssue(entries, format, folder, name, operation.kind === 'newFile' ? undefined : operation.source);
  if (issue) throw new RangeError(issue);

  if (operation.kind === 'newFile') {
    const bytes = new TextEncoder().encode(operation.text);
    if (bytes.length > maxTextSize || /\p{Cs}/u.test(operation.text)) throw new RangeError('Invalid text');
    if (/\.json$/i.test(name)) JSON.parse(operation.text);
    return [{ kind: 'write', path: target, bytes }];
  }

  const { source } = operation;
  const flat = format === 'spiffs';
  if (operation.kind === 'move' && !flat) return [{ kind: 'rename', path: source, newPath: target }];

  // SPIFFS directories exist only as filename prefixes. A move renames each
  // matching file, without allocating another copy of its contents.
  const items = entries.filter(entry => (entry.path === source || entry.path.startsWith(source + '/')) &&
    (!flat || entry.type === 'file')).sort((a, b) => a.path.length - b.path.length);
  if (!items.length) throw new RangeError('Empty selection');
  return items.map(({ path, type, size }) => {
    const next = target + path.slice(source.length);
    if (operation.kind === 'move') return { kind: 'rename', path, newPath: next };
    if (type === 'dir') return { kind: 'mkdir', path: next };
    const bytes = files.get(path);
    if (!bytes || bytes.length !== size) throw new Error('Incomplete snapshot');
    return { kind: 'write', path: next, bytes };
  });
}

export function fileUsage(entries: LittlefsEntry[]) {
  const files = entries.filter(entry => entry.type === 'file')
    .sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
  return { files, total: files.reduce((sum, file) => sum + file.size, 0) };
}
