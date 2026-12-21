export interface LittlefsDetails {
  version: '2.0' | '2.1';
  blockSize: number;
  blockCount: number;
  /** Maximum encoded length of one filename, in bytes. */
  nameMax: number;
  /** Includes allocated directory and file metadata blocks. */
  usedBlocks: number;
}

export type LittlefsEntryType = 'file' | 'dir';

export type LittlefsEntry = {
  name: string;
  path: string;
  type: LittlefsEntryType;
  size: number;
};

export type LittlefsUploadPayload = {
  file: File | null;
  path: string;
  isDir?: boolean;
};

export type LittlefsDiskVersionFormatter = (version: number) => string;
