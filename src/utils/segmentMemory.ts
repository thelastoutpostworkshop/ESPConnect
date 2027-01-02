import type { EspBinary } from './espBinary';

export type Segment = EspBinary['segments'][number];
export type Region = 'DROM' | 'IROM' | 'IRAM' | 'DRAM' | 'RTC_FAST' | 'RTC_SLOW' |
  'PSRAM' | 'LP_RAM' | 'SRAM' | 'FLASH' | 'padding' | 'unknown';
type Window = readonly [number, number, Region];

// Target-specific virtual address windows, end exclusive. Shared instruction
// and data windows cannot distinguish code from constants in a .bin.
// https://github.com/espressif/esp-idf/tree/master/components/soc (<target>/include/soc/soc.h)
// https://github.com/espressif/esptool/tree/master/esptool/targets
const slow: Window = [0x50000000, 0x50002000, 'RTC_SLOW'];
function shared(ramEnd: number, flashEnd: number, lpSize: number): Window[] {
  return [[0x40800000, ramEnd, 'SRAM'], [0x42000000, flashEnd, 'FLASH'],
    [0x50000000, 0x50000000 + lpSize, 'LP_RAM']];
}

const windows = new Map<number, Window[]>([
  [0x8266, [[0x3ffe8000, 0x40000000, 'DRAM'], [0x40100000, 0x40110000, 'IRAM'],
    [0x40200000, 0x40300000, 'IROM']]],
  [0, [[0x3f400000, 0x3f800000, 'DROM'], [0x400d0000, 0x40400000, 'IROM'],
    [0x3ffae000, 0x40000000, 'DRAM'], [0x40080000, 0x400c0000, 'IRAM'],
    [0x3ff80000, 0x3ff82000, 'RTC_FAST'], [0x400c0000, 0x400c2000, 'RTC_FAST'], slow]],
  [2, [[0x3f000000, 0x3ff80000, 'DROM'], [0x40080000, 0x40800000, 'IROM'],
    [0x3ffb0000, 0x40000000, 'DRAM'], [0x40020000, 0x40070000, 'IRAM'],
    [0x3ff9e000, 0x3ffa0000, 'RTC_FAST'], [0x40070000, 0x40072000, 'RTC_FAST'], slow]],
  [5, [[0x3c000000, 0x3c800000, 'DROM'], [0x42000000, 0x42800000, 'IROM'],
    [0x3fc80000, 0x3fce0000, 'DRAM'], [0x4037c000, 0x403e0000, 'IRAM'],
    [0x50000000, 0x50002000, 'RTC_FAST']]],
  [9, [[0x3c000000, 0x3e000000, 'DROM'], [0x42000000, 0x44000000, 'IROM'],
    [0x3fc88000, 0x3fd00000, 'DRAM'], [0x40370000, 0x403e0000, 'IRAM'],
    [0x600fe000, 0x60100000, 'RTC_FAST'], slow]],
  [12, [[0x3c000000, 0x3c400000, 'DROM'], [0x42000000, 0x42400000, 'IROM'],
    [0x3fca0000, 0x3fce0000, 'DRAM'], [0x4037c000, 0x403c0000, 'IRAM']]],
  [13, shared(0x40880000, 0x43000000, 0x4000)],
  [16, shared(0x40850000, 0x43000000, 0x1000)],
  [18, [[0x40000000, 0x44000000, 'FLASH'], [0x48000000, 0x4c000000, 'PSRAM'],
    [0x30100000, 0x30102000, 'SRAM'], [0x4ff00000, 0x4ffc0000, 'SRAM'],
    [0x50108000, 0x50110000, 'LP_RAM']]],
  [20, [[0x40800000, 0x40850000, 'SRAM'], [0x42000000, 0x44000000, 'FLASH']]],
  [23, shared(0x40860000, 0x44000000, 0x4000)],
  [25, shared(0x40850000, 0x43000000, 0x1000)],
  [28, [[0x42000000, 0x44000000, 'FLASH'], [0x40810000, 0x40860000, 'SRAM'],
    [0x50000000, 0x50004000, 'LP_RAM']]],
  [31, [[0x3c000000, 0x40000000, 'FLASH'], [0x30fe0000, 0x31000000, 'IRAM'],
    [0x31000000, 0x31200000, 'SRAM'], [0xc0000000, 0xc0008000, 'LP_RAM']]],
  [32, [[0x40000000, 0x44000000, 'FLASH'], [0x50000000, 0x54000000, 'PSRAM'],
    [0x2f000000, 0x2f080000, 'SRAM'],
    [0x2e000000, 0x2e008000, 'LP_RAM']]],
]);

export function segmentRegion(id: number, { address, length, offset }: Segment): Region {
  // The ESP8266 v2 outer header has no virtual address for the IROM payload.
  if (id === 0x8266 && offset === 16 && address === 0) return 'IROM';
  if (!windows.has(id)) return 'unknown';
  if (address === 0 && id !== 0x8266) return 'padding';
  return windows.get(id)?.find(([lo, hi]) =>
    address >= lo && address < hi && address + length <= hi)?.[2] ?? 'unknown';
}

export function memoryTotals(rows: readonly { region: Region; length: number }[]) {
  const totals = new Map<Region, number>();
  for (const { region, length } of rows) totals.set(region, (totals.get(region) ?? 0) + length);
  return Array.from(totals);
}

export function loadMethod(region: Region) {
  switch (region) {
    case 'IROM': case 'DROM': case 'FLASH': return 'segmentUx.mapped';
    case 'padding': return 'segmentUx.skip';
    case 'PSRAM': case 'unknown': return 'apps.unknown';
    default: return 'segmentUx.copied';
  }
}

export function containsEntry(s: Segment, entry: number) {
  return s.address !== 0 && entry >= s.address && entry < s.address + s.length;
}

// SOC_DIRAM_* windows from the target headers above. The same SRAM can
// appear at distinct instruction and data addresses. On the original ESP32
// the instruction window addresses the data window in reverse word order.
const aliases = new Map<number, [iram: number, end: number, dram: number]>([
  [0, [0x400a0000, 0x400c0000, 0x3ffe0000]],
  [2, [0x40020000, 0x40070000, 0x3ffb0000]],
  [5, [0x40380000, 0x403e0000, 0x3fc80000]],
  [9, [0x40378000, 0x403e0000, 0x3fc88000]],
  [12, [0x40380000, 0x403c0000, 0x3fca0000]],
]);

function sharedOverlap(id: number, a: Segment, b: Segment) {
  const alias = aliases.get(id);
  if (!alias) return false;
  const [base, end, dram] = alias;
  const [i, d] = a.address > b.address ? [a, b] : [b, a];
  const start = Math.max(base, i.address);
  const stop = Math.min(end, i.address + i.length);
  if (start >= stop) return false;
  const first = dram + (id === 0 ? end - stop : start - base);
  return d.address < first + (stop - start) && d.address + d.length > first;
}

type Issue = { kind: 'outside' | 'boundary' | 'overflow' | 'overlap' | 'unsupported'; index: number; other?: number };

export function segmentIssues(id: number, segments: readonly Segment[]) {
  const ranges = windows.get(id);
  const issues: Issue[] = [];
  if (!ranges) issues.push({ kind: 'unsupported', index: -1 });
  for (const [index, s] of segments.entries()) {
    if (!s.length || !s.address) continue;
    const end = s.address + s.length;
    if (end > 0x100000000) issues.push({ kind: 'overflow', index });
    else if (ranges && segmentRegion(id, s) === 'unknown') {
      const startsInside = ranges.some(([lo, hi]) => s.address >= lo && s.address < hi);
      issues.push({ kind: startsInside ? 'boundary' : 'outside', index });
    }
    for (let other = 0; other < index; other++) {
      const prev = segments[other];
      if (!prev.address || !prev.length) continue;
      if ((s.address < prev.address + prev.length && prev.address < end) || sharedOverlap(id, s, prev)) {
        issues.push({ kind: 'overlap', index, other });
      }
    }
  }
  return issues;
}
