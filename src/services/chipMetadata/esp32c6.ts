import type { ChipMetadata } from './types';
import type { ESPLoader } from 'tasmota-webserial-esptool';

// ESP32-C6 constants and metadata helpers (mirrors legacy target structure)
export const CHIP_NAME = 'ESP32-C6';
export const IMAGE_CHIP_ID = 13;
export const EFUSE_BASE = 0x600b0800;
export const EFUSE_BLOCK1_ADDR = EFUSE_BASE + 0x044;
export const MAC_EFUSE_REG = EFUSE_BASE + 0x044;
export const UART_CLKDIV_REG = 0x3ff40014;
export const UART_CLKDIV_MASK = 0xfffff;
export const UART_DATE_REG_ADDR = 0x6000007c;

export const FLASH_WRITE_SIZE = 0x400;
export const BOOTLOADER_FLASH_OFFSET = 0x0;

export const SPI_REG_BASE = 0x60002000;
export const SPI_USR_OFFS = 0x18;
export const SPI_USR1_OFFS = 0x1c;
export const SPI_USR2_OFFS = 0x20;
export const SPI_MOSI_DLEN_OFFS = 0x24;
export const SPI_MISO_DLEN_OFFS = 0x28;
export const SPI_W0_OFFS = 0x58;

export const IROM_MAP_START = 0x42000000;
export const IROM_MAP_END = 0x42800000;

export const MEMORY_MAP: Array<[number, number, string]> = [
  [0x00000000, 0x00010000, 'PADDING'],
  [0x42000000, 0x43000000, 'DROM'],
  [0x40800000, 0x40880000, 'DRAM'],
  [0x40800000, 0x40880000, 'BYTE_ACCESSIBLE'],
  [0x4004ac00, 0x40050000, 'DROM_MASK'],
  [0x40000000, 0x4004ac00, 'IROM_MASK'],
  [0x42000000, 0x43000000, 'IROM'],
  [0x40800000, 0x40880000, 'IRAM'],
  [0x50000000, 0x50004000, 'RTC_IRAM'],
  [0x50000000, 0x50004000, 'RTC_DRAM'],
  [0x600fe000, 0x60100000, 'MEM_INTERNAL2'],
];

export async function readEsp32C6Metadata(loader: ESPLoader): Promise<ChipMetadata> {
  // ESP-IDF esp32c6/esp_efuse_table.csv, BLK1 bits 114–135.
  const word3 = await safeCall(() => loader.readRegister(EFUSE_BLOCK1_ADDR + 3 * 4));
  const word4 = await safeCall(() => loader.readRegister(EFUSE_BLOCK1_ADDR + 4 * 4));
  const majorVersion = word3 === undefined ? undefined : (word3 >>> 22) & 3;
  const minorVersion = word3 === undefined ? undefined : (word3 >>> 18) & 15;

  return describeEsp32C6({
    crystalFreq: 40,
    macAddress: undefined,
    pkgVersion: word3 === undefined ? undefined : (word3 >>> 24) & 7,
    chipRevision: majorVersion === undefined || minorVersion === undefined
      ? loader.chipRevision ?? undefined
      : majorVersion * 100 + minorVersion,
    majorVersion,
    minorVersion,
    flashCap: word4 === undefined ? undefined : word4 & 7,
    blockVersionMajor: word3 === undefined ? undefined : word3 >>> 30,
    blockVersionMinor: word3 === undefined ? undefined : (word3 >>> 27) & 7,
  }, loader.chipName ?? CHIP_NAME);
}

// Both QFN32 variants use package code 1. Distinguish them using BLK1 W4.
// https://github.com/espressif/esptool/blob/master/esptool/targets/esp32c6.py
export function variantName(pkgVersion: number | undefined, flashCap?: number | null): string {
  if (pkgVersion === 1 && flashCap === 1) return 'ESP32-C6FH4';
  if (pkgVersion === 1 && flashCap === 2) return 'ESP32-C6FH8';
  return CHIP_NAME;
}

export function describeEsp32C6(
  fields: Omit<ChipMetadata, 'description' | 'features' | 'flashVendor' | 'psramVendor' | 'psramCap'>,
  fallbackName = CHIP_NAME,
): ChipMetadata {
  const { pkgVersion, majorVersion, minorVersion } = fields;
  const base = variantName(pkgVersion, fields.flashCap);
  const description = majorVersion === undefined || minorVersion === undefined
    ? fallbackName
    : `${base} (revision v${majorVersion}.${minorVersion})`;

  return {
    ...fields,
    description,
    features: ['Wi-Fi 6', 'BT 5 (LE)', 'IEEE802.15.4', 'Single Core + LP Core', '160MHz'],
    flashVendor: undefined,
    psramVendor: undefined,
    psramCap: undefined,
  };
}

async function safeCall<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}
