export type PartitionFilesystem = {
  detectedFilesystem?: 'littlefs' | 'fatfs' | 'spiffs' | 'erased' | 'unknown' | 'unverified';
  diskVersion?: '2.0' | '2.1';
  fatBits?: 12 | 16 | 32;
};

export type PartitionTableEntry = PartitionFilesystem & {
  encrypted?: boolean;
  readOnly?: boolean;
  label: string;
  type: number;
  subtype: number;
  offset: number;
  size: number;
};

export type PartitionSegment = {
  key: string;
  label: string;
  width: string;
  color: string;
  backgroundImage: string | null;
  sizeText: string;
  offsetHex: string;
  endHex: string;
  offset: number;
  size: number;
  typeHex: string;
  subtypeHex: string;
  typeLabel: string;
  subtypeLabel: string;
  isUnused: boolean;
  isReserved: boolean;
  showLabel: boolean;
  showMeta: boolean;
  tooltipLines: string[];
};

export type UnusedFlashSummary = {
  bytes: number;
  readable: string;
};

export type FormattedPartitionRow = PartitionFilesystem & {
  label: string;
  typeLabel: string;
  subtypeLabel: string;
  typeHex: string;
  subtypeHex: string;
  offset: number;
  offsetHex: string;
  size: number;
  sizeText: string;
  color: string;
  backgroundImage: string | null;
  type?: number;
  subtype?: number;
  isUnused?: boolean;
  isReserved?: boolean;
};
