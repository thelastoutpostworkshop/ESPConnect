import type { DeviceDetails } from '../types/device-details';
import type { AppPartitionMetadata, RecordedOta } from '../types/app-partitions';
import type { PartitionTableEntry } from '../types/partitions';
import { IMAGE_CHIP_ID as classic, BOOTLOADER_FLASH_OFFSET as classicBoot } from '../services/chipMetadata/esp32';
import { IMAGE_CHIP_ID as s3, BOOTLOADER_FLASH_OFFSET as s3Boot } from '../services/chipMetadata/esp32s3';
import { IMAGE_CHIP_ID as c3, BOOTLOADER_FLASH_OFFSET as c3Boot } from '../services/chipMetadata/esp32c3';
import { IMAGE_CHIP_ID as c6, BOOTLOADER_FLASH_OFFSET as c6Boot } from '../services/chipMetadata/esp32c6';
import { IMAGE_CHIP_ID as h2, BOOTLOADER_FLASH_OFFSET as h2Boot } from '../services/chipMetadata/esp32h2';

type StartupTarget = { offset: number; chipId: number };

const targets = new Map<string, StartupTarget>([
  ['ESP32', { chipId: classic, offset: classicBoot }],
  ['ESP32-S3', { chipId: s3, offset: s3Boot }],
  ['ESP32-C3', { chipId: c3, offset: c3Boot }],
  ['ESP32-C6', { chipId: c6, offset: c6Boot }],
  ['ESP32-H2', { chipId: h2, offset: h2Boot }],
]);

export function firmwareTarget(chipId: number) {
  for (const [name, target] of targets) {
    if (target.chipId === chipId) return { name, offset: target.offset };
  }
}

export const headerSize = 24; // esp_image_header_t

export function startupTarget(details: DeviceDetails | null, capacity: number | null) {
  if (!details || !capacity || details.facts.find(fact => fact.label === 'Flash Encryption')?.value !== 'disabled') {
    return null;
  }
  const chip = targets.get(details.name);
  return chip && capacity >= chip.offset + headerSize ? chip : null;
}

export interface StartupFinding {
  key: string;
  status: 'success' | 'warning' | 'info';
  params?: Record<string, string | number>;
}

const hex = (offset: number) => '0x' + offset.toString(16).toUpperCase();

// Report evidence from the headers only. An OTA selection does not prove that an image ran.
export function startupFindings(
  target: StartupTarget,
  header: Uint8Array,
  table: { entries: PartitionTableEntry[]; offset: number; invalid: boolean },
  apps: AppPartitionMetadata[],
  ota: RecordedOta | null,
): StartupFinding[] {
  if (header.length !== headerSize) throw new Error('Incomplete bootloader header');
  const erased = header.every(byte => byte === 0xff);
  const matches = header[0] === 0xe9 && header[1] >= 1 && header[1] <= 16 &&
    new DataView(header.buffer, header.byteOffset, header.length).getUint16(12, true) === target.chipId;
  const findings: StartupFinding[] = [{
    key: erased ? 'healthUx.erased' : matches ? 'healthUx.header' : 'healthUx.invalid',
    status: matches ? 'success' : 'warning', params: { offset: hex(target.offset) },
  }];
  if (table.invalid || !table.entries.length) {
    findings.push({ key: table.invalid ? 'healthUx.badTable' : 'healthUx.missingTable', status: 'warning' });
    return findings;
  }
  findings.push({ key: 'healthUx.table', status: 'success', params: { offset: hex(table.offset) } });
  if (!table.entries.some(entry => entry.type === 0)) {
    findings.push({ key: 'apps.alerts.noApplications', status: 'warning' });
    return findings;
  }
  const valid = apps.filter(app => app.valid).length;
  const empty = apps.filter(app => app.erasedPrefix).length;
  const other = apps.length - valid - empty;
  findings.push({ key: 'healthUx.apps', status: !valid || other ? 'warning' : 'success', params: { valid, empty, other } });
  if (ota?.status === 'selected') {
    const selected = apps.find(app => app.offset === ota.offset);
    findings.push(selected?.valid
      ? { key: 'apps.inspection.selection', status: 'info', params: { slot: ota.slotLabel, sequence: ota.sequence } }
      : { key: 'healthUx.badSelection', status: 'warning', params: { slot: ota.slotLabel } });
  } else if (ota?.status === 'no-selection') {
    findings.push({ key: 'apps.inspection.noSelection', status: 'info' });
  } else if (ota?.status === 'unavailable') {
    findings.push({ key: 'apps.inspection.unavailable', status: 'warning' });
  }
  return findings;
}
