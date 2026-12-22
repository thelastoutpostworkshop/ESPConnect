import { describe, expect, it, vi } from 'vitest';
import type { ESPLoader } from 'tasmota-webserial-esptool';
import { describeEsp32C6, readEsp32C6Metadata, variantName } from './esp32c6';

describe('ESP32-C6 metadata', () => {
  it.each([
    [0, 1, 'ESP32-C6'],
    [1, 1, 'ESP32-C6FH4'],
    [1, 2, 'ESP32-C6FH8'],
    [1, 3, 'ESP32-C6'],
    [1, undefined, 'ESP32-C6'],
    [undefined, 2, 'ESP32-C6'],
  ] as const)('resolves package %s with flash code %s', (pkg, cap, expected) => {
    expect(variantName(pkg, cap)).toBe(expected);
  });

  it('decodes the four-bit minor revision and package independently of the major revision', async () => {
    const readRegister = vi.fn().mockResolvedValueOnce(0xa9b40000).mockResolvedValueOnce(0xd2);
    const result = await readEsp32C6Metadata({ readRegister } as unknown as ESPLoader);
    expect(readRegister.mock.calls).toEqual([[0x600b0850], [0x600b0854]]);
    expect(result).toMatchObject({
      description: 'ESP32-C6FH8 (revision v2.13)',
      chipRevision: 213, majorVersion: 2, minorVersion: 13, pkgVersion: 1,
      blockVersionMajor: 2, blockVersionMinor: 5, flashCap: 2, crystalFreq: 40,
    });
  });

  it('keeps the loader fallback when C6 register reads are unavailable', async () => {
    const readRegister = vi.fn().mockRejectedValue(new Error('Read unavailable'));
    const loader = { readRegister, chipRevision: 7, chipName: 'ESP32-C6' } as unknown as ESPLoader;
    expect(await readEsp32C6Metadata(loader)).toMatchObject({
      description: 'ESP32-C6', chipRevision: 7, majorVersion: undefined,
      minorVersion: undefined, pkgVersion: undefined, flashCap: undefined,
    });
  });

  it('describes ESPStub fields without inferring S3 flash vendors or PSRAM', () => {
    const result = describeEsp32C6({
      pkgVersion: 0, majorVersion: 0, minorVersion: 2, chipRevision: 2, crystalFreq: 40,
      blockVersionMajor: 1, blockVersionMinor: 2, flashCap: 0, macAddress: '02:03:04:05:06:07',
    });
    expect(result).toMatchObject({
      description: 'ESP32-C6 (revision v0.2)', crystalFreq: 40, macAddress: '02:03:04:05:06:07',
      features: expect.arrayContaining(['Wi-Fi 6', 'BT 5 (LE)', 'IEEE802.15.4', 'Single Core + LP Core']),
      flashVendor: undefined, psramCap: undefined, psramVendor: undefined,
    });
  });
});
