// Host-only data from ESP-IDF esp_chip_id_t and esptool's IMAGE_CHIP_ID /
// BOOTLOADER_FLASH_OFFSET. Keep it independent of loader and writer support.
// https://github.com/espressif/esptool/tree/master/esptool/targets
const targets = new Map<number, { name: string; boot: number }>([
  [0x00, { name: 'ESP32', boot: 0x1000 }],
  [0x02, { name: 'ESP32-S2', boot: 0x1000 }],
  [0x05, { name: 'ESP32-C3', boot: 0 }],
  [0x09, { name: 'ESP32-S3', boot: 0 }],
  [0x0c, { name: 'ESP32-C2', boot: 0 }],
  [0x0d, { name: 'ESP32-C6', boot: 0 }],
  [0x10, { name: 'ESP32-H2', boot: 0 }],
  [0x12, { name: 'ESP32-P4', boot: 0x2000 }],
  [0x14, { name: 'ESP32-C61', boot: 0 }],
  [0x17, { name: 'ESP32-C5', boot: 0x2000 }],
  [0x19, { name: 'ESP32-H21', boot: 0 }],
  [0x1c, { name: 'ESP32-H4', boot: 0x2000 }],
  [0x1f, { name: 'ESP32-E22', boot: 0 }],
  [0x20, { name: 'ESP32-S31', boot: 0x2000 }],
]);

export const imageTargetIds = Array.from(targets.keys());

export function imageTargetName(id: number): string | undefined {
  return targets.get(id)?.name;
}

// The default bootloader address in a complete flash image. Standalone
// firmware always starts at file offset zero, regardless of this address.
export function imageBootOffset(id: number): number | undefined {
  return targets.get(id)?.boot;
}
