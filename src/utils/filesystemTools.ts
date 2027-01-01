import type { VolumeOperation } from './volumeTools';
import { SPIFFS_TEXT_EXTENSIONS } from '../constants/filesystems';
import type { LittlefsEntry, LittlefsUploadPayload } from '../types/littlefs';
import { storeZip } from './partitionArchive';

export type Replacement = { path: string; before: Uint8Array; after: Uint8Array };
export interface FileTools {
  getFile(path: string, preview?: boolean): Uint8Array | undefined;
  getOriginal(path: string): Uint8Array | undefined;
  canUndo(): boolean;
  canRedo(): boolean;
  undoLast(): Promise<boolean | undefined>;
  redoLast(): Promise<boolean | undefined>;
  upload(batch: LittlefsUploadPayload[], compare: (files: Replacement[]) => Promise<boolean>): Promise<unknown>;
  writeText(path: string, original: Uint8Array, bytes: Uint8Array): Promise<boolean | undefined>;
  removeMany(paths: string[]): void;
  archive(paths?: string[], folder?: string): void;
  allEntries(): LittlefsEntry[];
  stageOperation(operation: VolumeOperation): Promise<boolean | undefined>;
  exportImage(): void;
}

// A selection belongs to one folder. Include descendants of selected directories,
// and never let stale or forged paths expand an operation outside that folder.
export function selectedEntries(entries: LittlefsEntry[], folder: string, paths?: string[]) {
  const prefix = folder === '/' ? '/' : folder + '/';
  const roots = new Set(paths);
  const found = new Set<string>();
  const selected = entries.filter(entry => {
    if (!entry.path.startsWith(prefix)) return false;
    const root = prefix + entry.path.slice(prefix.length).split('/', 1)[0];
    if (entry.path === root) found.add(root);
    return !paths || roots.has(root);
  });
  if (!selected.length || [...roots].some(path => !found.has(path))) throw new Error('Invalid selection');
  return selected;
}

export function folderArchive(entries: LittlefsEntry[], cached: ReadonlyMap<string, Uint8Array>, folder: string, paths?: string[]) {
  const start = folder === '/' ? 1 : folder.length + 1;
  const files = selectedEntries(entries, folder, paths).map(entry => {
    const name = entry.path.slice(start);
    if (entry.type === 'dir') return { name: name + '/', bytes: new Uint8Array() };
    const bytes = cached.get(entry.path);
    if (!bytes || bytes.length !== entry.size) throw new Error('Incomplete snapshot');
    return { name, bytes };
  });
  return storeZip(files);
}

export const maxTextSize = 256 * 1024;
const textTypes = new Set([...SPIFFS_TEXT_EXTENSIONS, 'config', 'toml', 'env', 'properties', 'jsm', 'mjs']);
export function textFile(name: string) {
  const i = name.lastIndexOf('.');
  return i >= 0 && textTypes.has(name.slice(i + 1).toLowerCase());
}

export function decodeText(bytes: Uint8Array) {
  if (bytes.length > maxTextSize) return;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) return text;
  } catch {
    // Binary file or another character encoding. Never silently replace bytes.
  }
}

export function encodeText(text: string, original: Uint8Array) {
  const before = decodeText(original);
  if (before === undefined) throw new Error('Not UTF-8 text');
  const bom = original[0] === 0xef && original[1] === 0xbb && original[2] === 0xbf;
  const newline = before.match(/\r\n?|\n/)?.[0] ?? '\n';
  return new TextEncoder().encode((bom ? '\ufeff' : '') + text.replace(/\r\n?|\n/g, newline));
}

// Reindent validated JSON without changing large numbers, repeated keys, escape
// sequences or field order. Limit expansion for deeply nested input.
export function formatJson(input: string) {
  JSON.parse(input);
  let output = '';
  let depth = 0;
  let last = '';
  const line = () => '\n' + '  '.repeat(depth);
  for (const [token] of input.matchAll(/"(?:\\.|[^"\\])*"|[^\s"{}[\],:]+|[{}[\],:]/g)) {
    if (token === '}' || token === ']') {
      depth--;
      if (last !== '{' && last !== '[') output += line();
    } else if (last === '{' || last === '[' || last === ',') {
      output += line();
    }
    if (token === '{' || token === '[') depth++;
    output += token === ':' ? ': ' : token;
    if (output.length > maxTextSize) throw new RangeError('Too large');
    last = token;
  }
  return output + (/[\r\n]$/.test(input) ? '\n' : '');
}
