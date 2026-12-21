export type AppPartitionMetadata = {
  key: string;
  label: string;
  slotLabel: string;
  subtype: number;
  offset: number;
  offsetHex: string;
  size: number;
  sizeText: string;
  valid: boolean;
  erasedPrefix?: boolean;
  isActive: boolean;
  entryAddress: number | null;
  entryAddressHex: string | null;
  segmentCount: number | null;
  projectName: string | null;
  version: string | null;
  built: string | null;
  buildDate: string | null;
  buildTime: string | null;
  idfVersion: string | null;
  descriptorFound: boolean;
  error: string | null;
};

// The OTA record identifies a boot selection. It cannot tell us what actually ran.
export type RecordedOta =
  | { status: 'selected'; slotLabel: string; offset: number; sequence: number }
  | { status: 'absent' | 'no-selection' | 'unavailable' };

export interface ApplicationInspection {
  apps: AppPartitionMetadata[];
  ota: RecordedOta;
}
