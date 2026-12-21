import { describe, expect, it, vi } from 'vitest';
import type { ESPLoader } from 'tasmota-webserial-esptool';
import { describeEsp32H2, readEsp32H2Metadata } from '../src/services/chipMetadata/esp32h2';
import { EMBEDDED_FLASH_CAPACITY, PACKAGE_LABELS, packageFormFactor } from '../src/constants/chipLabels';

const fields = {
  crystalFreq: 32,
  macAddress: '02:03:04:05:06:07',
  pkgVersion: 0,
  chipRevision: 1,
  majorVersion: 0,
  minorVersion: 1,
  flashCap: 2,
  blockVersionMajor: 1,
  blockVersionMinor: 3,
};

describe('ESP32-H2 metadata', () => {
  it('keeps the supplied H2 fields without inferring S3 memory or vendor labels', () => {
    const metadata = describeEsp32H2(fields);
    expect(metadata).toEqual({
      ...fields,
      description: 'ESP32-H2 (revision v0.1)',
      features: ['BT 5 (LE)', 'IEEE802.15.4', 'Single Core', '96MHz'],
      flashVendor: undefined,
      psramVendor: undefined,
      psramCap: undefined,
    });
  });

  it('keeps H2 package and embedded flash codes distinct from C3 and S3', () => {
    expect(PACKAGE_LABELS['ESP32-H2'](0)).toBe('ESP32-H2 (QFN32)');
    expect(PACKAGE_LABELS['ESP32-H2'](7)).toBeNull();
    expect(packageFormFactor('ESP32-H2', 'QFN32')).toContain('4 mm x 4 mm');
    expect(packageFormFactor('ESP32-C3', 'QFN32')).toContain('5 mm x 5 mm');
    expect(EMBEDDED_FLASH_CAPACITY['ESP32-H2'][1]).toBe('4MB');
    expect(EMBEDDED_FLASH_CAPACITY['ESP32-S3'][1]).toBe('8MB');
  });

  it('keeps the legacy unknown-package description', () => {
    expect(describeEsp32H2({ ...fields, pkgVersion: 7 }).description).toBe('unknown ESP32-H2 (revision v0.1)');
  });

  it('formats the loader and decoded H2 revision identically', async () => {
    const readRegister = vi.fn(async (address: number) => {
      if (address === 0x600b0854) return 0xfffffff8;
      if (address === 0x600b0850) return (2 << 21) | (5 << 18) | 0xff000000;
      throw new Error('Unexpected register');
    });
    const loader = { chipRevision: 205, readRegister } as unknown as ESPLoader;
    const metadata = await readEsp32H2Metadata(loader);
    expect(readRegister).toHaveBeenCalledTimes(2);
    expect(metadata).toEqual(describeEsp32H2({
      ...fields, majorVersion: 2, minorVersion: 5, chipRevision: 205,
      macAddress: undefined, flashCap: undefined, blockVersionMajor: undefined, blockVersionMinor: undefined,
    }));
    expect(metadata.description).toBe('ESP32-H2 (revision v2.5)');
  });

  it('uses the loader name when the revision is unavailable and keeps valid package data', async () => {
    const loader = {
      chipName: 'H2 fallback',
      readRegister: async (address: number) => {
        if (address === 0x600b0854) return 0;
        throw new Error('Unavailable');
      },
    } as unknown as ESPLoader;
    expect(await readEsp32H2Metadata(loader)).toMatchObject({
      description: 'H2 fallback', pkgVersion: 0, majorVersion: undefined, minorVersion: undefined,
    });
  });
});
