import { describe, expect, it } from 'vitest';
import { compareFiles } from '../utils/textComparison';
import { maxTextSize } from '../utils/filesystemTools';

const encode = (s: string) => new TextEncoder().encode(s);
describe('file comparison', () => {
  it('uses byte positions and keeps Unicode characters intact', () => {
    const { difference, sides } = compareFiles(encode('hé🌳!'), encode('hé🌴!'));
    expect(difference).toBe(6);
    expect(sides.map(s => s.changed)).toEqual(['🌳', '🌴']);
    expect(sides[0]).toEqual({ size: 8, prefix: 'hé', changed: '🌳', suffix: '!' });
  });

  it('allows empty files, additions and shortened drafts', () => {
    expect(compareFiles(encode(''), encode('')).difference).toBeNull();
    expect(compareFiles(encode('x'), encode('xy')).difference).toBe(1);
    const { difference, sides } = compareFiles(encode('abc'), encode('ac'));
    expect(difference).toBe(1);
    expect(sides.map(s => s.changed)).toEqual(['b', '']);
    expect(sides[1].suffix).toBe('c');
  });

  it('shows only sizes and byte offsets for binary or oversized sides', () => {
    const binary = compareFiles(Uint8Array.of(0), encode('text'));
    expect(binary.difference).toBe(0);
    expect(binary.sides[0]).toEqual({ size: 1 });
    expect(binary.sides[1].prefix).toBe('text');
    const large = new Uint8Array(maxTextSize + 1).fill(65);
    expect(compareFiles(large, large).sides[0]).toEqual({ size: large.length });
  });
});
