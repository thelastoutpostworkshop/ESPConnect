import { describe, expect, it } from 'vitest';
import { imageBootOffset, imageTargetName } from './espImageTargets';

describe('offline ESP image targets', () => {
  it.each([
    [0, 'ESP32', 0x1000], [2, 'ESP32-S2', 0x1000],
    [5, 'ESP32-C3', 0], [9, 'ESP32-S3', 0], [12, 'ESP32-C2', 0],
    [13, 'ESP32-C6', 0], [16, 'ESP32-H2', 0], [18, 'ESP32-P4', 0x2000],
    [20, 'ESP32-C61', 0], [23, 'ESP32-C5', 0x2000], [25, 'ESP32-H21', 0],
    [28, 'ESP32-H4', 0x2000], [31, 'ESP32-E22', 0], [32, 'ESP32-S31', 0x2000],
  ] as const)('recognizes image ID %i as %s', (id, name, offset) => {
    expect(imageTargetName(id)).toBe(name);
    expect(imageBootOffset(id)).toBe(offset);
  });

  it('preserves unknown IDs, including the local ESP8266 family sentinel', () => {
    for (const id of [1, 0x8266, 0xffff, -1, 23.5, NaN]) {
      expect(imageTargetName(id)).toBeUndefined();
      expect(imageBootOffset(id)).toBeUndefined();
    }
  });
});
