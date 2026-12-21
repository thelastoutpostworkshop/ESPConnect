import type { AppPartitionMetadata } from '../types/app-partitions';
import { formatBytes } from './formatBytes';

type AppEntry = Pick<AppPartitionMetadata, 'label' | 'subtype' | 'offset' | 'size'>;

export function createAppPartition(entry: AppEntry): AppPartitionMetadata {
  const slotLabel =
    entry.subtype === 0x00
      ? 'factory'
      : entry.subtype >= 0x10 && entry.subtype <= 0x1f
        ? `ota_${entry.subtype - 0x10}`
        : `subtype_0x${entry.subtype.toString(16)}`;

  const offsetHex = `0x${entry.offset.toString(16).toUpperCase()}`;
  const sizeText = formatBytes(entry.size) ?? `${entry.size} bytes`;
  const displayName = entry.label?.trim() || slotLabel.toUpperCase();

  return {
    key: `${slotLabel}-${entry.offset}`,
    label: displayName,
    slotLabel,
    subtype: entry.subtype,
    offset: entry.offset,
    offsetHex,
    size: entry.size,
    sizeText,
    isActive: false,
    valid: false,
    segmentCount: null,
    entryAddress: null,
    entryAddressHex: null,
    projectName: null,
    version: null,
    built: null,
    buildDate: null,
    buildTime: null,
    idfVersion: null,
    descriptorFound: false,
    error: null,
  };
}

interface AppDescriptor {
  projectName?: string;
  version?: string;
  time?: string;
  date?: string;
  idfVersion?: string;
}

// Both readers provide at least the eight-byte image header here. Each reader
// decides how to locate and validate the descriptor before handing it to the UI.
export function applyAppHeader(
  appInfo: AppPartitionMetadata,
  buffer: Uint8Array,
  descriptor?: AppDescriptor | null,
) {
  appInfo.valid = true;
  appInfo.segmentCount = buffer[1];
  appInfo.entryAddress = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength).getUint32(4, true);
  appInfo.entryAddressHex = `0x${appInfo.entryAddress.toString(16).toUpperCase()}`;

  if (!descriptor) return;
  appInfo.descriptorFound = true;
  appInfo.projectName = descriptor.projectName || null;
  appInfo.version = descriptor.version || null;
  appInfo.buildTime = descriptor.time || null;
  appInfo.buildDate = descriptor.date || null;
  appInfo.idfVersion = descriptor.idfVersion || null;
  appInfo.built = [descriptor.date, descriptor.time].filter(Boolean).join(' ').trim() || null;
}
