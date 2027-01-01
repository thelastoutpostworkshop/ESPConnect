export type PartitionId = number | string;

export type FilesystemPartitionOption = {
  id: PartitionId;
  label: string;
  offset: number;
  size: number;
  sizeText?: string;
  diskVersion?: string;
  fatBits?: number;
};

export type FilesystemUsage = {
  capacityBytes: number;
  usedBytes: number;
  freeBytes: number;
};

export interface SpiffsDetails {
  pageSize: number;
  blockSize: number;
  blockCount: number;
  /** Live index and data pages. */
  usedPages: number;
  /** Non-lookup page slots. Unused slots may require garbage collection. */
  totalPages: number;
}

export interface FatfsDetails {
  fatBits: 12 | 16;
  wearLevelled: boolean;
  sectorSize: number;
  sectorsPerCluster: number;
  /** Data area only. Reserved sectors, tables and the fixed root directory are excluded. */
  clusterCount: number;
  usedClusters: number;
}

export type FilesystemEntryType = 'file' | 'dir';

export type FilesystemEntry = {
  name?: string;
  size?: number;
  type?: FilesystemEntryType | string;
  path?: string;
};

export type FilePreviewMode = 'text' | 'image' | 'audio';

export type FilePreviewInfo = {
  mode: FilePreviewMode;
  mime?: string;
  ext?: string;
};

export type FilePreviewInfoInput = FilePreviewInfo | FilePreviewMode | boolean | null | undefined;

export type FilePreviewInfoResolver = (name: string) => FilePreviewInfoInput;

export type FilesystemUploadPayload = {
  file: File;
};
