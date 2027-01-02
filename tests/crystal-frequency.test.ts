import { describe, expect, it } from 'vitest';
import { readEsp32Metadata } from '../src/services/chipMetadata/esp32';
import { readEsp8266Metadata } from '../src/services/chipMetadata/esp8266';
import { readEsp32C2Metadata } from '../src/services/chipMetadata/esp32c2';
import { readEsp32C5Metadata } from '../src/services/chipMetadata/esp32c5';

const targets = [
  { name: 'ESP32', read: readEsp32Metadata, register: 0x3ff40014, divider: 1, crystals: [26, 40] },
  { name: 'ESP8266', read: readEsp8266Metadata, register: 0x60000014, divider: 2, crystals: [26, 40] },
  { name: 'ESP32-C2', read: readEsp32C2Metadata, register: 0x60000014, divider: 1, crystals: [26, 40] },
  { name: 'ESP32-C5', read: readEsp32C5Metadata, register: 0x60000014, divider: 1, crystals: [40, 48] },
];

describe.each(targets)('$name crystal frequency', target => {
  for (const crystal of target.crystals) {
    it.each([115200, 460800, 921600, 2000000])(`reports ${crystal} MHz at %i baud`, async baud => {
      const uartDivider = Math.floor(crystal * 1_000_000 * target.divider / baud);
      const metadata = await target.read({
        readRegister: async address => address === target.register ? uartDivider : 0,
      }, baud);
      expect(metadata.crystalFreq).toBe(crystal);
    });
  }

  it('keeps metadata available when the UART register cannot be read', async () => {
    const metadata = await target.read({
      async readRegister(address) {
        if (address === target.register) throw new Error('Register read failed');
        return 0;
      },
    }, 460800);
    expect(metadata.crystalFreq).toBeUndefined();
    expect(metadata.description).toBeTruthy();
    expect(metadata.features).toBeDefined();
  });
});
