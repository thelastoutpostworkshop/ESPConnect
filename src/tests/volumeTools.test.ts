import { describe, expect, it } from 'vitest';
import type { LittlefsEntry } from '../types/littlefs';
import { maxTextSize } from '../utils/filesystemTools';
import { destinationIssue, fileUsage, planVolumeOperation } from '../utils/volumeTools';

const data = new Map([
  ['/a/sub/notes.txt', Uint8Array.of(255, 0, 1)],
  ['/a/file', new Uint8Array()],
  ['/aa/file', Uint8Array.of(2)],
]);
const entries: LittlefsEntry[] = [...data.keys(), '/a/sub', '/aa', '/a', '/a/empty', '/target'].map(path => ({
  path, name: path.split('/').at(-1)!, type: data.has(path) ? 'file' : 'dir', size: data.get(path)?.length ?? 0,
}));
const target = { source: '/a', folder: '/target', name: 'backup' };

describe('volume operations', () => {
  it('creates UTF-8 text in the requested folder and preserves JSON numbers', () => {
    const text = '{"id":9007199254740993,"text":"héllo"}';
    const request = { kind: 'newFile', folder: '/target', name: 'data.JSON', text } as const;
    expect(planVolumeOperation(entries, data, 'littlefs', request)).toEqual([
      { kind: 'write', path: '/target/data.JSON', bytes: new TextEncoder().encode(text) },
    ]);
    expect(() => planVolumeOperation(entries, data, 'spiffs', { ...request, text: '{' })).toThrow();
    expect(() => planVolumeOperation(entries, data, 'fatfs', { ...request, name: 'data.txt', text: 'a'.repeat(maxTextSize + 1) })).toThrow();
  });

  it('refuses to overwrite files or directories, including case-insensitive FAT names', () => {
    const create = { kind: 'newFile', folder: '/a', name: 'FILE', text: '' } as const;
    expect(() => planVolumeOperation(entries, data, 'fatfs', create)).toThrow('exists');
    expect(planVolumeOperation(entries, data, 'spiffs', create)).toEqual([
      { kind: 'write', path: '/a/FILE', bytes: new Uint8Array() },
    ]);
    expect(destinationIssue(entries, 'fatfs', '/a', 'Sub')).toBe('exists');
    expect(destinationIssue(entries, 'fatfs', '/a', 'trailing.')).toBe('invalidName');
    expect(destinationIssue(entries, 'littlefs', '/a', 'file')).toBe('exists');
  });

  it.each(['', ' ', '.', '..', 'a/b', 'a\\b', 'a\0', 'a\u202e', '\ud800'])('rejects unsafe file names (%j)', name => {
    expect(destinationIssue(entries, 'spiffs', '/', name)).toBe('invalidName');
  });

  it('rejects missing sources, stale destinations and transfers into the source tree', () => {
    expect(destinationIssue(entries, 'fatfs', '/a', 'new', '/a')).toBe('invalidFolder');
    expect(destinationIssue(entries, 'littlefs', '/a/sub', 'new', '/a')).toBe('invalidFolder');
    expect(destinationIssue(entries, 'spiffs', '/aa', 'new', '/a')).toBeUndefined();
    expect(destinationIssue(entries, 'littlefs', '/a/file', 'new')).toBe('invalidFolder');
    expect(destinationIssue(entries, 'spiffs', '/', 'new', '/missing')).toBe('invalidFolder');
    expect(() => planVolumeOperation(entries, data, 'littlefs', {
      kind: 'move', ...target, folder: '/a/sub',
    })).toThrow();
  });

  it('copies parents before children, preserves empty directories and excludes sibling prefixes', () => {
    expect(planVolumeOperation(entries, data, 'littlefs', { kind: 'copy', ...target })).toEqual([
      { kind: 'mkdir', path: '/target/backup' },
      { kind: 'mkdir', path: '/target/backup/sub' },
      { kind: 'write', path: '/target/backup/file', bytes: data.get('/a/file') },
      { kind: 'mkdir', path: '/target/backup/empty' },
      { kind: 'write', path: '/target/backup/sub/notes.txt', bytes: data.get('/a/sub/notes.txt') },
    ]);
    expect(() => planVolumeOperation(entries, new Map(), 'fatfs', { kind: 'copy', ...target })).toThrow();
  });

  it('moves whole real folders with one rename and handles SPIFFS folders as filename prefixes', () => {
    const move = { ...target, kind: 'move' } as const;
    for (const format of ['fatfs', 'littlefs'] as const) {
      expect(planVolumeOperation(entries, data, format, move)).toEqual([
        { kind: 'rename', path: '/a', newPath: '/target/backup' },
      ]);
    }
    expect(planVolumeOperation(entries, data, 'spiffs', move)).toEqual([
      { kind: 'rename', path: '/a/file', newPath: '/target/backup/file' },
      { kind: 'rename', path: '/a/sub/notes.txt', newPath: '/target/backup/sub/notes.txt' },
    ]);
    expect(planVolumeOperation(entries, data, 'spiffs', { ...target, kind: 'copy' })).toEqual([
      { kind: 'write', path: '/target/backup/file', bytes: data.get('/a/file') },
      { kind: 'write', path: '/target/backup/sub/notes.txt', bytes: data.get('/a/sub/notes.txt') },
    ]);
  });

  it('counts each file once by size, including nested and zero-length files', () => {
    const { files, total } = fileUsage(entries);
    expect(total).toBe(4);
    expect(files.map(file => file.path)).toEqual(['/a/sub/notes.txt', '/aa/file', '/a/file']);
    expect(fileUsage([])).toEqual({ files: [], total: 0 });
  });
});
