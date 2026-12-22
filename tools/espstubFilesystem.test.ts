import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { readFilesystem } from '../../ESPStub/client/src/filesystem';
import { filesystemEditor, filesystemView } from './espstubFilesystem';

const load = (name: string) => new Uint8Array(readFileSync('../ESPStub/client/tests/fixtures/' + name));

async function setup() {
  const image = load('fatfs/demo.bin');
  const volume = await readFilesystem(image.length,
    async i => image.subarray(i * 4096, (i + 1) * 4096), [], 'fatfs', true);
  const base = 0x30000;
  const original = image.slice();
  const flash = image.slice();
  let refuse = false;
  const commit = vi.fn<Parameters<typeof filesystemEditor>[4]>(async (expected, writes) => {
    expect(expected).toEqual(flash);
    if (refuse) return 'changed';
    for (const { offset, bytes } of writes) {
      expect(offset % 4096).toBe(0);
      expect(bytes.length).toBe(4096);
      expect(bytes).not.toEqual(flash.subarray(offset - base, offset - base + 4096));
      flash.set(bytes, offset - base);
    }
    return 'saved';
  });
  const editor = filesystemEditor('fatfs', base, image, filesystemView(volume, image.length), commit);
  return { editor, original, flash, commit, refuse() { refuse = true; } };
}

const edit = { kind: 'write', path: '/check.bin', bytes: Uint8Array.of(1, 2, 3) } as const;

it('stages an entire batch or none of it, and saves only changed sectors', async () => {
  const { editor, original, flash, commit } = await setup();
  const before = editor.backup();
  before.fill(0);
  const draft = await editor.stage([edit]);
  expect(editor.backup()).toEqual(original);
  expect(draft.cachedFiles.get(edit.path)).toEqual(edit.bytes);
  const count = editor.changedSectors;
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(original.length / 4096);
  await expect(editor.stage([{ kind: 'delete', path: edit.path }, { kind: 'mkdir', path: '/../bad' }])).rejects.toThrow();
  expect(editor.changedSectors).toBe(count);
  expect(commit).not.toHaveBeenCalled();
  await expect(editor.save(vi.fn())).resolves.toBe('saved');
  expect(commit.mock.calls[0][1]).toHaveLength(count);
  expect(editor.changedSectors).toBe(0);
  expect(editor.backup()).toEqual(flash);
  await expect(editor.save(vi.fn())).rejects.toThrow();
  const fresh = await readFilesystem(flash.length, async i => flash.subarray(i * 4096, i * 4096 + 4096), [], 'fatfs', true);
  expect(fresh.files.find(f => f.path === edit.path)?.bytes).toEqual(edit.bytes);
  await editor.stage(original);
  await editor.save(vi.fn());
  expect(flash).toEqual(original);
});

it('retains the draft on a stale source and rejects invalid partition images', async () => {
  const { editor, original, flash, refuse, commit } = await setup();
  for (const invalid of [original.subarray(1), new Uint8Array(original.length), load('littlefs/demo.bin')]) {
    await expect(editor.stage(invalid)).rejects.toThrow();
    expect(editor.changedSectors).toBe(0);
  }
  expect(commit).not.toHaveBeenCalled();
  await editor.stage([edit]);
  refuse();
  expect(await editor.save(vi.fn())).toBe('changed');
  expect(editor.changedSectors).toBeGreaterThan(0);
  expect(editor.backup()).toEqual(original);
  expect(flash).toEqual(original);
});
