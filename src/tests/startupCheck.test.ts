import { describe, expect, it } from 'vitest';
import { startupFindings, startupTarget } from '../utils/startupCheck';
import { createAppPartition } from '../utils/applications';
import type { DeviceDetails } from '../types/device-details';

function details(name: string, encryption = 'disabled'): DeviceDetails {
  return {
    name, description: '', features: [], mac: null, flashSize: null, crystal: null, factGroups: [],
    facts: [{ label: 'Flash Encryption', value: encryption, icon: null }],
  };
}

const target = { offset: 0, chipId: 5 };
const app = { label: 'app0', type: 0, subtype: 0x10, offset: 0x10000, size: 0x100000 };
const table = { entries: [app], offset: 0x8000, invalid: false };

describe('Startup check', () => {
  it.each([
    ['ESP32', 0, 0x1000], ['ESP32-C3', 5, 0], ['ESP32-S3', 9, 0], ['ESP32-C6', 13, 0], ['ESP32-H2', 16, 0],
  ] as const)('uses the %s image ID and bootloader address', (name, chipId, offset) => {
    expect(startupTarget(details(name), 0x400000)).toEqual({ chipId, offset });
  });

  it('refuses encrypted and unverified snapshots', () => {
    expect(startupTarget(details('ESP8266'), 0x400000)).toBeNull();
    expect(startupTarget(details('ESP32-C3', 'ENABLED'), 0x400000)).toBeNull();
    expect(startupTarget(details('ESP32-C3', 'unknown'), 0x400000)).toBeNull();
    expect(startupTarget(details('ESP32-C3'), null)).toBeNull();
  });

  it('distinguishes erased, malformed and wrong-chip headers', () => {
    const bytes = new Uint8Array(24).fill(0xff);
    const inspect = () => startupFindings(target, bytes, { ...table, invalid: true }, [], null);
    expect(inspect().map(f => f.key)).toEqual(['healthUx.erased', 'healthUx.badTable']);
    bytes.set([0xe9, 1]);
    bytes.set([9, 0], 12);
    expect(inspect()[0].key).toBe('healthUx.invalid');
    bytes[12] = 5;
    expect(inspect()[0].key).toBe('healthUx.header');
    bytes[1] = 17;
    expect(inspect()[0].key).toBe('healthUx.invalid');
    bytes[1] = 0;
    expect(inspect()[0].key).toBe('healthUx.invalid');
  });

  it('flags a recorded OTA slot with an empty header', () => {
    const slot = { ...createAppPartition(app), erasedPrefix: true };
    const findings = startupFindings(target, new Uint8Array(24), table, [slot],
      { status: 'selected', offset: app.offset, slotLabel: 'ota_0', sequence: 1 });
    expect(findings.at(-1)).toEqual({ key: 'healthUx.badSelection', status: 'warning', params: { slot: 'ota_0' } });
  });
});
