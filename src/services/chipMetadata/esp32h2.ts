import type { ChipMetadata } from './types';
import type { ESPLoader } from 'tasmota-webserial-esptool';

// ESP32-H2 constants and metadata helpers (mirrors legacy target structure)
export const CHIP_NAME = 'ESP32-H2';
export const IMAGE_CHIP_ID = 16;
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

export const USB_RAM_BLOCK = 0x800;
export const UARTDEV_BUF_NO_USB = 3;
export const UARTDEV_BUF_NO = 0x3fcef14c;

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

export async function readEsp32H2Metadata(loader: ESPLoader): Promise<ChipMetadata> {
  const word4 = await safeCall(() => loader.readRegister(EFUSE_BLOCK1_ADDR + 4 * 4));
  const word3 = await safeCall(() => loader.readRegister(EFUSE_BLOCK1_ADDR + 4 * 3));

  return describeEsp32H2({
    crystalFreq: 32,
    macAddress: undefined,
    pkgVersion: word4 === undefined ? undefined : word4 & 0x07,
    chipRevision: loader.chipRevision ?? undefined,
    majorVersion: word3 === undefined ? undefined : (word3 >>> 21) & 0x03,
    minorVersion: word3 === undefined ? undefined : (word3 >>> 18) & 0x07,
    flashCap: undefined,
    blockVersionMajor: undefined,
    blockVersionMinor: undefined,
  }, loader.chipName ?? CHIP_NAME);
}

// Both backends supply decoded fields. Keep H2 features independent of S3 memory codes.
export function describeEsp32H2(
  fields: Omit<ChipMetadata, 'description' | 'features' | 'flashVendor' | 'psramVendor' | 'psramCap'>,
  fallbackName = CHIP_NAME,
): ChipMetadata {
  const { pkgVersion, majorVersion, minorVersion } = fields;
  const base = pkgVersion === 0 ? CHIP_NAME : 'unknown ESP32-H2';
  const description = pkgVersion === undefined || majorVersion === undefined || minorVersion === undefined
    ? fallbackName
    : `${base} (revision v${majorVersion}.${minorVersion})`;

  return {
    ...fields,
    description,
    features: ['BT 5 (LE)', 'IEEE802.15.4', 'Single Core', '96MHz'],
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
