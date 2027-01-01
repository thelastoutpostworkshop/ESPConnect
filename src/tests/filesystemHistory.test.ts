import { computed } from 'vue';
import { describe, expect, it } from 'vitest';
import { useFilesystemHistory } from '../composables/useFilesystemHistory';
import { sectorSize } from '../utils/flashProgram';

describe('local filesystem history', () => {
  it('replays exact bytes in both directions, including format and restore markers', () => {
    const history = useFilesystemHistory();
    const status = computed(() => [history.canUndo(), history.canRedo()]);
    const original = new Uint8Array(sectorSize * 3).fill(0xff);
    const formatted = original.slice();
    formatted[0] = 12;
    formatted[sectorSize * 3 - 1] = 3;
    const restored = formatted.slice();
    restored[sectorSize + 40] = 44;
    expect(status.value).toEqual([false, false]);
    history.record(original, formatted, undefined, 'format');
    history.record(formatted, restored, 'format', 'restore');
    expect(status.value).toEqual([true, false]);

    const undoRestore = history.prepare('undo', () => restored.slice())!;
    expect(undoRestore.kind).toBe('format');
    expect(undoRestore.image).toEqual(formatted);
    // A failed decode must leave the stack unchanged.
    expect(status.value).toEqual([true, false]);
    undoRestore.accept();
    expect(status.value).toEqual([true, true]);
    const undoFormat = history.prepare('undo', () => formatted.slice())!;
    expect(undoFormat.kind).toBeUndefined();
    expect(undoFormat.image).toEqual(original);
    undoFormat.accept();
    expect(status.value).toEqual([false, true]);

    const redoFormat = history.prepare('redo', () => original.slice())!;
    expect(redoFormat.kind).toBe('format');
    expect(redoFormat.image).toEqual(formatted);
    redoFormat.accept();
    const redoRestore = history.prepare('redo', () => formatted.slice())!;
    expect(redoRestore.kind).toBe('restore');
    expect(redoRestore.image).toEqual(restored);
    redoRestore.accept();
    expect(status.value).toEqual([true, false]);
  });

  it('keeps redo across no-ops, drops it for new edits, and discards stale operations after reset', () => {
    const history = useFilesystemHistory();
    const original = Uint8Array.of(0);
    const changed = Uint8Array.of(1);
    history.record(original, changed);
    history.prepare('undo', () => changed.slice())!.accept();
    history.record(original, original.slice());
    expect(history.canRedo()).toBe(true);
    history.record(original, Uint8Array.of(2));
    expect(history.canRedo()).toBe(false);
    const obsolete = history.prepare('undo', () => Uint8Array.of(2))!;
    history.clear();
    obsolete.accept();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });

  it('retains only changed sectors within a budget and never keeps a partial operation', () => {
    const history = useFilesystemHistory(2 * sectorSize);
    const original = new Uint8Array(3 * sectorSize);
    const one = original.slice();
    one[1] = 1;
    const two = one.slice();
    two[sectorSize + 1] = 2;
    const three = two.slice();
    three[2 * sectorSize + 1] = 3;
    history.record(original, one);
    history.record(one, two);
    history.record(two, three);
    history.prepare('undo', () => three.slice())!.accept();
    history.prepare('undo', () => two.slice())!.accept();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
    history.record(one, one.slice().fill(4));
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });

  it('caps the number of revisions and keeps the most recent ones', () => {
    const history = useFilesystemHistory();
    for (let i = 0; i < 33; i++) history.record(Uint8Array.of(i), Uint8Array.of(i + 1));
    for (let i = 33; i > 1; i--) {
      const step = history.prepare('undo', () => Uint8Array.of(i))!;
      expect(step.image[0]).toBe(i - 1);
      step.accept();
    }
    expect(history.canUndo()).toBe(false);
  });
});
