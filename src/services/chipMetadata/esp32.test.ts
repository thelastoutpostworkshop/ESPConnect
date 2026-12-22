import { describe, expect, it, vi } from 'vitest';
import type { ESPLoader } from 'tasmota-webserial-esptool';
import { describeEsp32, IMAGE_CHIP_ID, readEsp32Metadata, UART_CLKDIV_REG } from './esp32';

const fields = {
  macAddress: '02:03:04:05:06:07',
  pkgVersion: 1,
  majorVersion: 3,
  minorVersion: 1,
  chipRevision: 301,
  singleCore: false,
  bluetoothDisabled: false,
  ratedMHz: 240,
  codingScheme: 1,
};

describe('ESP32 metadata', () => {
  it('preserves both revision fields and uses the classic ECO index for package labels', () => {
    expect(IMAGE_CHIP_ID).toBe(0);
    expect(describeEsp32({
      ...fields, uartDivider: 347, uartBaudRate: 115200,
      vrefCalibrated: true, blk3PartiallyReserved: true,
    })).toEqual({
      variant: 'ESP32-D0WD-V3',
      description: 'ESP32-D0WD-V3 (revision v3.1)',
      features: [
        'Wi-Fi', 'BT', 'Dual Core', '240MHz',
        'VRef calibration in efuse', 'BLK3 partially reserved', 'Coding Scheme 3/4',
      ],
      crystalFreq: 40, macAddress: fields.macAddress, pkgVersion: 1,
      chipRevision: 3, majorVersion: 3, minorVersion: 1,
      flashCap: undefined, flashVendor: undefined, psramCap: undefined, psramVendor: undefined,
      blockVersionMajor: undefined, blockVersionMinor: undefined,
    });
  });

  it('leaves missing measurements absent and respects the CPU and Bluetooth fuses', () => {
    const result = describeEsp32({
      ...fields, pkgVersion: 0, singleCore: true, bluetoothDisabled: true, ratedMHz: undefined,
      majorVersion: 0, minorVersion: 0, codingScheme: 0,
    });
    expect(result).toMatchObject({
      description: 'ESP32-S0WDQ6 (revision v0.0)', chipRevision: 0,
      features: ['Wi-Fi', 'Single Core', 'Coding Scheme None'],
      crystalFreq: undefined,
    });
  });

  it.each([
    [2, 1, 'ESP32-D2WD', true, false],
    [4, 2, 'ESP32-U4WDH', true, false],
    [5, 1, 'ESP32-PICO-D4', true, false],
    [5, 3, 'ESP32-PICO-V3', true, false],
    [6, 3, 'ESP32-PICO-V3-02', true, true],
    [7, 3, 'ESP32-D0WDR2-V3', false, true],
    [8, 3, 'Unknown ESP32', false, false],
  ] as const)('maps package %i revision %i without guessing capacities', (pkgVersion, majorVersion, name, flash, psram) => {
    const result = describeEsp32({ ...fields, pkgVersion, majorVersion, ratedMHz: 160, codingScheme: 3 });
    expect(result.description).toBe(`${name} (revision v${majorVersion}.1)`);
    expect(result.features).toContain('160MHz');
    expect(result.features).toContain('Coding Scheme None');
    expect(result.features?.includes('Embedded Flash')).toBe(flash);
    expect(result.features?.includes('Embedded PSRAM')).toBe(psram);
    expect(result.flashCap).toBeUndefined();
    expect(result.psramCap).toBeUndefined();
  });

  it.each([
    [347, 115200, 40],
    [226, 115200, 26],
    [208, 115200, 24],
    [0xf00010, 1500000, 26],
    [43, 921600, 40],
    [25, 1000000, undefined],
    [347, 921600, undefined],
    [347, undefined, undefined],
    [undefined, 115200, undefined],
    [0, 115200, undefined],
    [0xffffffff, 115200, undefined],
  ] as const)('estimates the crystal from UART divider %s at %s baud', (uartDivider, uartBaudRate, expected) => {
    expect(describeEsp32({ ...fields, uartDivider, uartBaudRate }).crystalFreq).toBe(expected);
  });

  it('keeps the original loader description, features and ECO fields', async () => {
    const registers = new Map([
      [0x3ff5a00c, 0xa200], [0x3ff5a010, 0], [0x3ff5a014, 0x100000],
      [0x3ff5a018, 1], [0x3ff6607c, 0x80000000], [UART_CLKDIV_REG, 347],
    ]);
    const readRegister = vi.fn(async (address: number) => registers.get(address));
    const legacy = await readEsp32Metadata({ readRegister } as unknown as ESPLoader, 115200);
    expect(legacy).toMatchObject({
      description: 'ESP32-D0WD-V3 (revision 3)', features: describeEsp32(fields).features,
      crystalFreq: 40, chipRevision: 3, majorVersion: undefined, minorVersion: undefined,
      macAddress: undefined, pkgVersion: 1,
    });
  });
});
