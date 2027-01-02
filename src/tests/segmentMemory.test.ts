import { expect, it } from 'vitest';
import { segmentIssues, containsEntry, loadMethod, memoryTotals, segmentRegion } from '../utils/segmentMemory';

const at = (address: number, length = 4, offset = 32) => ({ address, offset, length });
const s3 = [at(0x3c150020, 692708), at(0x3fc95600, 19516), at(0x40374000, 8648),
  at(0x42000020, 1344192), at(0x403761c8, 62388), at(0x500011d4, 32), at(0x600fe000, 96)];

it('identifies all seven S3 ranges, including both RTC banks', () => {
  expect(s3.map(s => segmentRegion(9, s))).toEqual(['DROM', 'DRAM', 'IRAM', 'IROM', 'IRAM', 'RTC_SLOW', 'RTC_FAST']);
});

it('uses the target and full range, keeping ambiguous and unknown addresses distinct', () => {
  expect(segmentRegion(13, at(0x42000020))).toBe('FLASH');
  expect(segmentRegion(13, at(0x40800000))).toBe('SRAM');
  expect(segmentRegion(0, at(0x42000020))).toBe('unknown');
  expect(segmentRegion(0xffff, at(0x40374000))).toBe('unknown');
  expect(segmentRegion(9, at(0x403dfffc, 8))).toBe('unknown');
  expect(segmentRegion(9, at(0x403dfffc))).toBe('IRAM');
  expect(segmentRegion(9, at(0))).toBe('padding');
  expect(segmentRegion(0x8266, at(0, 128, 16))).toBe('IROM');
});

it('counts the two adjacent IRAM payloads once without including segment headers', () => {
  const totals = new Map(memoryTotals(s3.map(s => ({ ...s, region: segmentRegion(9, s) }))));
  expect(totals.get('IRAM')).toBe(71036);
  expect(totals.size).toBe(6);
});

it('does not assume unknown ranges are copied', () => {
  expect(loadMethod('DROM')).toBe('segmentUx.mapped');
  expect(loadMethod('IRAM')).toBe('segmentUx.copied');
  expect(loadMethod('unknown')).toBe('apps.unknown');
});

it('matches an entry exactly on the second segment boundary and ignores padding', () => {
  expect(s3.filter(s => containsEntry(s, 0x403761c8))).toEqual([s3[4]]);
  expect(containsEntry(at(0), 0)).toBe(false);
});

it('checks virtual ranges, skips padding and accepts exact boundaries', () => {
  expect(segmentIssues(9, s3)).toEqual([]);
  expect(segmentIssues(9, [at(0), at(0), at(0x403dfffc, 8), at(0x403dfffc),
    at(0xffffffff), at(0x14000000)]).map(x => x.kind)).toEqual(['boundary', 'overlap', 'overflow', 'outside']);
  expect(segmentIssues(255, s3)).toEqual([{ kind: 'unsupported', index: -1 }]);
});

it('detects shared instruction and data RAM without counting adjacent bytes twice', () => {
  for (const [id, dram, iram] of [
    [9, 0x3fc88000, 0x40378000], [5, 0x3fc80000, 0x40380000],
    [2, 0x3ffb0000, 0x40020000], [12, 0x3fca0000, 0x40380000],
  ]) {
    expect(segmentIssues(id, [at(dram), at(iram)])).toEqual([{ kind: 'overlap', index: 1, other: 0 }]);
    expect(segmentIssues(id, [at(iram), at(dram + 4)])).toEqual([]);
  }
  expect(segmentIssues(9, [at(0x40377ffc, 8), at(0x3fc88000)])).toHaveLength(1);
  expect(segmentIssues(0, [at(0x3ffffffc), at(0x400a0000)])).toEqual([{ kind: 'overlap', index: 1, other: 0 }]);
  expect(segmentIssues(0, [at(0x3ffffff8), at(0x400a0000)])).toEqual([]);
});
