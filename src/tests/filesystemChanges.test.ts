import { describe, expect, it } from 'vitest';
import { filesystemChanges, filesystemSnapshot, undoFile } from '../utils/filesystemChanges';

describe('pending filesystem changes', () => {
  it('tracks added, removed and same-size modified files in every folder', () => {
    const bytes = Uint8Array.of(1, 2);
    const original = new Map([['/docs/test.txt', bytes], ['/old', bytes], ['/same', bytes]]);
    const staged = new Map([['/docs/test.txt', Uint8Array.of(2, 1)], ['/new', bytes], ['/same', bytes.slice()]]);
    expect(filesystemChanges(original, staged).map(({ kind, path }) => [kind, path])).toEqual([
      ['modified', '/docs/test.txt'], ['removed', '/old'], ['added', '/new'],
    ]);
    expect(undoFile(original, staged, '/docs/test.txt')).toEqual([{ kind: 'write', path: '/docs/test.txt', bytes }]);
    expect(undoFile(original, staged, '/new')).toEqual([{ kind: 'delete', path: '/new' }]);
    expect(undoFile(original, staged, '/old')).toEqual([{ kind: 'write', path: '/old', bytes }]);
  });

  it('restores removed parents in order and prevents undoing nonempty added directories', () => {
    const original = new Map<string, Uint8Array | null>([['/a', null], ['/a/b', null], ['/a/b/f', new Uint8Array()]]);
    expect(undoFile(original, new Map(), '/a/b/f')).toEqual([
      { kind: 'mkdir', path: '/a' }, { kind: 'mkdir', path: '/a/b' },
      { kind: 'write', path: '/a/b/f', bytes: new Uint8Array() },
    ]);
    expect(filesystemChanges(new Map(), original)).toMatchObject([
      { path: '/a', blocked: true }, { path: '/a/b', blocked: true }, { path: '/a/b/f', blocked: false },
    ]);
  });

  it('ignores inferred SPIFFS folders and keeps volume-level actions visible on dirty images', () => {
    const files = new Map([['/a/f', Uint8Array.of(1)]]);
    const snapshot = filesystemSnapshot({
      entries: [{ name: 'a', type: 'dir', path: '/a', size: 0 }],
      cachedFiles: files,
      details: { pageSize: 256, blockSize: 4096, blockCount: 4, usedPages: 1, totalPages: 60 },
    });
    expect(snapshot).toEqual(files);
    expect(filesystemChanges(snapshot, files)).toEqual([{ path: null, kind: 'metadata' }]);
    expect(filesystemChanges(snapshot, files, 'restore')).toEqual([{ path: null, kind: 'restore' }]);
    expect(filesystemChanges(snapshot, new Map(), 'format')).toMatchObject([
      { path: null, kind: 'format' }, { path: '/a/f', kind: 'removed' },
    ]);
  });
});
