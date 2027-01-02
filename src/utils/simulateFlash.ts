import type { FlashRange } from '../services/deviceBackend';
import type { FlashPartitionOption } from '../types/flash-firmware';

type Span = Pick<FlashPartitionOption, 'offset' | 'size' | 'baseLabel'>;
type Impact = 'preserved' | 'replaced' | 'partial' | 'erased' | 'partialErase';

// The writer restores untouched edge bytes for a normal write. Erase-first
// covers the full chip, even when only one file is supplied.
function covered(part: Span, ranges: readonly FlashRange[]) {
  let cursor = part.offset;
  let count = 0;
  for (const range of [...ranges].sort((a,b) => a.offset - b.offset)) {
    const end = Math.min(part.offset + part.size, range.offset + range.length);
    count += Math.max(0, end - Math.max(cursor, range.offset));
    cursor = Math.max(cursor, end);
  }
  return count;
}

export function simulateFlash(parts: readonly Span[], affected: readonly FlashRange[], writes: readonly FlashRange[]) {
  const groups = new Map<Impact, string[]>();
  for (const part of parts) {
    const touched = covered(part, affected);
    const replaced = covered(part, writes);
    const status = !touched ? 'preserved' : replaced === part.size ? 'replaced' :
      replaced ? 'partial' : touched === part.size ? 'erased' : 'partialErase';
    const names = groups.get(status) ?? [];
    names.push(part.baseLabel);
    groups.set(status, names);
  }
  return Array.from(groups, ([status,names]) => ({ status, names }));
}
