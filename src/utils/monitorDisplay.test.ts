import { describe, expect, it } from 'vitest';
import { MonitorBuffer, monitorFilter, monitorPlot } from './monitorDisplay';

describe('serial monitor display', () => {
  it('keeps receive times aligned across split lines, scrollback rollover and clear', () => {
    const buffer = new MonitorBuffer(8);
    buffer.append('abc', 1);
    buffer.append('d\r\n', 2);
    buffer.append('\ne', 3);
    expect(buffer.times).toEqual([1, 3, 3]);
    buffer.append('fgh\nx', 4);
    expect(buffer.text).toBe('\n\nefgh\nx');
    expect(buffer.times).toEqual([1, 3, 3, 4]);
    buffer.append('a much longer burst\nlast', 5);
    expect(buffer.times).toEqual([5, 5]);
    buffer.clear();
    expect(buffer.times).toEqual([]);
    expect(buffer.text).toBe('');
  });

  it('highlights literal terms independently with original UTF-16 offsets', () => {
    expect(monitorFilter('   ')).toBeNull();
    expect(monitorFilter('.* | [ ] | Err | é')!('İErr .* [ ] É')).toEqual([
      { start: 1, end: 4, color: 2 }, { start: 5, end: 7, color: 0 },
      { start: 8, end: 11, color: 1 }, { start: 12, end: 13, color: 3 },
    ]);
  });

  it('plots bounded numeric streams without mistaking boot text or overflow for samples', () => {
    const plot = monitorPlot(['Boot 1', '0x42', '1e309', '1 junk', 'temp=-1.5,bat:3.6', 'temp=2e1,bat:3.5']
      .map(plain => ({ plain })));
    expect(plot).toMatchObject({ min: -1.5, max: 20, count: 2,
      series: [{ name: 'temp', latest: 20 }, { name: 'bat', latest: 3.5 }] });
    expect(monitorPlot(Array(200).fill({ plain: '1' }))?.count).toBe(120);
    expect(monitorPlot([{ plain: '-1e308,1e308' }])?.series[0].path).not.toMatch(/NaN|Infinity/);
    expect(monitorPlot([{ plain: 'ESP32-C3' }])).toBeNull();
  });
});
