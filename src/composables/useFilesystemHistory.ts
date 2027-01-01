import { shallowReactive } from 'vue';
import type { ImageChange } from '../utils/filesystemChanges';
import { sectorSize } from '../utils/flashProgram';

export type HistoryDirection = 'undo' | 'redo';
type Revision = {
  before?: ImageChange;
  after?: ImageChange;
  size: number;
  sectors: { offset: number; delta: Uint8Array }[];
};

// Keep only changed sectors. XOR is its own inverse, so a single delta covers
// both directions and restores the exact filesystem metadata and unused bytes.
export function useFilesystemHistory(maxBytes = 16 * 1024 * 1024) {
  const past = shallowReactive<Revision[]>([]);
  const future = shallowReactive<Revision[]>([]);

  function clear() {
    past.length = future.length = 0;
  }

  function record(previous: Uint8Array, current: Uint8Array, before?: ImageChange, after?: ImageChange) {
    if (previous.length !== current.length) return clear();
    const sectors: Revision['sectors'] = [];
    for (let offset = 0; offset < previous.length; offset += sectorSize) {
      const end = Math.min(previous.length, offset + sectorSize);
      let first = offset;
      while (first < end && previous[first] === current[first]) first++;
      if (first === end) continue;
      if ((sectors.length + 1) * sectorSize > maxBytes) return clear();
      const delta = new Uint8Array(end - offset);
      for (let i = first; i < end; i++) delta[i - offset] = previous[i] ^ current[i];
      sectors.push({ offset, delta });
    }
    if (!sectors.length && before === after) return;
    future.length = 0;
    past.push({ size: previous.length, sectors, before, after });
    let count = past.reduce((sum, step) => sum + step.sectors.length, 0);
    while (past.length > 32 || count * sectorSize > maxBytes) count -= past.shift()!.sectors.length;
  }

  function prepare(direction: HistoryDirection, download: () => Uint8Array) {
    const [source, destination] = direction === 'undo' ? [past, future] : [future, past];
    const step = source.at(-1);
    if (!step) return;
    const image = download();
    if (step.size !== image.length) return;
    for (const { offset, delta } of step.sectors) {
      for (let i = 0; i < delta.length; i++) image[offset + i] ^= delta[i];
    }
    return {
      image,
      kind: direction === 'undo' ? step.before : step.after,
      // Move the cursor only after the same editor has verified this image.
      accept() {
        if (source.at(-1) !== step) return;
        source.pop();
        destination.push(step);
      },
    };
  }

  return { canUndo: () => past.length > 0, canRedo: () => future.length > 0, clear, record, prepare };
}
