import { describe, expect, it } from 'vitest';
import type { ESPLoader } from 'tasmota-webserial-esptool';
import { describeEsp32C3, readEsp32C3Metadata } from './esp32c3';
import { buildSecurityFacts } from '../securityInfo';

describe('ESP32-C3 metadata', () => {
  it('describes the same package, split revision and flash fields from either loader', async () => {
    const registers = new Map([
      [0x60008850, (1 << 27) | (1 << 21) | (5 << 18)],
      [0x60008854, 1], [0x60008858, (1 << 24) | (1 << 23)],
    ]);
    const loader = {
      readRegister: async (address: number) => registers.get(address),
      macAddr: () => [2, 3, 4, 5, 6, 7],
      chipRevision: 113,
    } as unknown as ESPLoader;
    const trial = describeEsp32C3({
      pkgVersion: 1, majorVersion: 1, minorVersion: 13, chipRevision: 113, crystalFreq: 40,
      blockVersionMajor: undefined, blockVersionMinor: undefined, flashCap: 1, flashVendor: 'XMC',
      macAddress: '02:03:04:05:06:07',
    });
    expect(await readEsp32C3Metadata(loader)).toEqual(trial);
    expect(trial).toMatchObject({
      description: 'ESP8685 (QFN28) (revision v1.13)', features: ['Wi-Fi', 'BLE', 'Embedded Flash 4MB (XMC)'],
      psramVendor: undefined, psramCap: undefined,
    });
  });

  it('keeps the legacy loader fallback when registers are unavailable', async () => {
    const loader = { chipName: 'ESP32-C3', chipRevision: 4 } as ESPLoader;
    expect(await readEsp32C3Metadata(loader)).toMatchObject({
      description: 'ESP32-C3', chipRevision: 4, features: ['Wi-Fi', 'BLE'], flashCap: undefined,
    });
  });

  it.each([[0, 'enabled'], [1 << 8, 'disabled']] as const)('reports the USB flag for C3 security flags %i', (flags, expected) => {
    const facts = buildSecurityFacts({ flags, flashCryptCnt: 0, keyPurposes: [], chipId: 5, apiVersion: 0 }, 'ESP32-C3');
    expect(facts.find(fact => fact.label === 'USB Protection')?.value).toBe(expected);
  });
});
