import type { EspBinary } from '../utils/espBinary';
import type { MonitorExit, MonitorRequest } from './serialMonitor';
import type { NvsViewResult } from '../lib/nvs/nvsParser';
import type { FatfsDetails, SpiffsDetails } from '../types/filesystem';
import type { PartitionFilesystem, PartitionTableEntry } from '../types/partitions';
import type { LittlefsDetails, LittlefsEntry } from '../types/littlefs';
import type { ApplicationInspection } from '../types/app-partitions';
import type { ChipMetadata } from './chipMetadata/types';
import { createEsptoolClient, requestSerialPort, type ConnectHandshakeResult } from './esptoolClient';

export type NvsReadResult =
  | { status: 'ok'; result: NvsViewResult }
  | { status: 'unsupported' | 'unavailable' | 'corrupt' };

export type FilesystemEdit =
  | { kind: 'write'; path: string; bytes: Uint8Array }
  | { kind: 'delete'; path: string }
  | { kind: 'mkdir'; path: string }
  | { kind: 'rename'; path: string; newPath: string }
  | { kind: 'format' };

export type FilesystemView = {
  entries: LittlefsEntry[];
  details: LittlefsDetails | FatfsDetails | SpiffsDetails;
  /** All live files in the selected partition, keyed by absolute path. */
  cachedFiles: ReadonlyMap<string, Uint8Array>;
};

export interface FilesystemEditor {
  readonly size: number;
  readonly changedSectors: number;
  backup(): Uint8Array;
  /** A copy of the verified draft, independent of the original backup. */
  download(): Uint8Array;
  stage(changes: readonly FilesystemEdit[] | Uint8Array): Promise<FilesystemView>;
  save(onProgress: (phase: 'check' | 'verify', completed: number, total: number) => void): Promise<'saved' | 'changed'>;
}

export type NewFilesystemFormat = 'littlefs20' | 'littlefs21' | 'spiffs' | 'fat12' | 'fat16';

export interface FilesystemImage {
  download(): Uint8Array;
  readonly changedSectors: number;
  readonly detected: PartitionFilesystem;
  save?: FilesystemEditor['save'];
}

export interface FilesystemCreator {
  readonly formats: readonly NewFilesystemFormat[];
  readonly backedUp: boolean;
  readonly writable: boolean;
  backup(download: (bytes: Uint8Array) => void): void;
  prepare(format: NewFilesystemFormat): Promise<FilesystemImage>;
}

export type FilesystemReadResult =
  | ({ status: 'ok'; editor?: FilesystemEditor } & FilesystemView)
  | { status: 'otherFormat'; format: 'LittleFS' | 'SPIFFS' | 'FATFS' }
  | { status: 'unavailable' | 'corrupt' };

export interface FilesystemRequest {
  expectedFormat: 'littlefs' | 'fatfs' | 'spiffs';
  offset: number;
  signal: AbortSignal;
  onProgress: (bytesRead: number, totalBytes: number) => void;
}

export interface FlashRange {
  offset: number;
  length: number;
}

export type FlashDownloadRequest = {
  signal: AbortSignal;
  onProgress: (progress: { rangeIndex: number; bytesRead: number; totalBytes: number }) => void;
} & (
  | { mode: 'entire' }
  | { mode: 'regions'; ranges: readonly FlashRange[]; fromTable: boolean }
);

export type FlashChange =
  | ({ kind: 'erase' } & FlashRange)
  | { kind: 'write'; offset: number; bytes: Uint8Array; eraseFirst: boolean }
  | { kind: 'batch'; images: readonly { offset: number; bytes: Uint8Array }[] }
  | { kind: 'restore'; bytes: Uint8Array };

export interface FlashProgrammer {
  /** Undefined for raw data, an empty array for a recognized but invalid table. */
  partitionTable(bytes: Uint8Array): PartitionTableEntry[] | undefined;
  readonly chipId: number;
  readonly capacity: number;
  // Programming consumes the current snapshot. On success the returned reader owns the new layout.
  run(change: FlashChange, signal: AbortSignal, onProgress: (progress: {
    phase: 'verify' | 'refresh'; completed: number; total: number;
  }) => void): Promise<{ verifiedBytes: number; snapshot: FlashSnapshot }>;
}

export interface OfflineImage {
  records?: OtaSector[];
  partial?: boolean;
  readNvsKeys?(offset: number): { namespace: string; key: string; type: string; value?: unknown }[] | undefined;
  bytes: Uint8Array;
  kind: 'backup';
  name: string;
  flashBytes: number;
  reader: InspectionReader;
  table: Extract<InspectionResult['table'], { status: 'ok' }> & { checksum: 'valid' | 'absent' };
  boot?: { offset: number; target: string; entry: number; segments: number };
}

export interface OtaSector {
  sequence: number;
  state: string;
  checksum: 'erased' | 'valid' | 'invalid';
}
export type ImageSource = { file: File; offset?: number };
type ImageFile = { name: string; bytes: Uint8Array; flashBytes: number };
export type LocalImage = OfflineImage | (ImageFile & (
  | { kind: 'bundle'; parts: ImageSource[] }
  | { kind: 'table'; entries: PartitionTableEntry[] }
  | { kind: 'ota'; records: OtaSector[] }
  | { kind: 'nvs'; entry: PartitionTableEntry; reader: InspectionReader;
      nvsKeys?: { namespace: string; key: string; type: string; value: unknown }[] }
  | { kind: 'executable'; binary: EspBinary }
  | { kind: 'filesystem'; reader: InspectionReader; entry: PartitionTableEntry; format: FilesystemRequest['expectedFormat'] }
));

export type FlashSnapshot = Pick<InspectionResult, 'reader' | 'flashBytes' | 'table'>;

export interface RegisterDiagnostics {
  readonly registers: readonly { readonly name: string; readonly address: number; readonly writeMask: number }[];
  read(address: number): Promise<number>;
  test(address: number, value: number, mask: number): Promise<
    | { status: 'ok'; before: number; after: number; restored: number }
    | { status: 'refused' }
    | { status: 'restoreFailed' }
  >;
}

// A reader keeps the chosen port and verified identity between short sessions.
// Closing it cancels the current operation and waits for the port to be released.
export interface InspectionReader {
  /** An assisted classic ESP32 session may still own the port between operations. */
  readonly portRetained?: boolean;
  monitor(request: MonitorRequest): Promise<MonitorExit>;
  /** Exclusive read address limit in bytes. Readers without an override use 24-bit addresses. */
  readonly flashReadLimit?: number;
  readonly programmer: FlashProgrammer | null;
  readonly diagnostics: RegisterDiagnostics | null;
  readFlash(request: FlashDownloadRequest): Promise<Uint8Array[]>;
  flashMd5(range: FlashRange, fromTable: boolean, signal: AbortSignal): Promise<string>;
  readApplications(): Promise<ApplicationInspection>;
  canReadNvs(offset: number): boolean;
  readNvs(offset: number): Promise<NvsReadResult>;
  checkErased(offset: number, signal: AbortSignal): Promise<boolean>;
  filesystemCreator(offset: number): Promise<FilesystemCreator>;
  canReadFilesystem(offset: number, format: FilesystemRequest['expectedFormat']): boolean;
  readFilesystem(request: FilesystemRequest): Promise<FilesystemReadResult>;
  close(): Promise<void>;
}

export interface InspectionResult {
  transport: 'uart' | 'usb';
  reader: InspectionReader | null;
  esp: ConnectHandshakeResult;
  metadata: ChipMetadata;
  flashId: number;
  flashBytes: number | undefined;
  table:
    | {
        status: 'ok';
        tableOffset: number;
        entries: PartitionTableEntry[];
      }
    | { status: 'unavailable'; reason: 'not-found' | 'invalid' | 'unsupported' };
}

export type InspectBoard = (
  port: SerialPort,
  signal: AbortSignal,
  log: (message: string) => void,
  selectedBaud: () => number,
  assistReset?: (signal?: AbortSignal) => Promise<void>,
) => Promise<InspectionResult>;

// Select one implementation before the port picker opens. A failed inspection
// must never retry on a different backend.
export type DeviceBackend =
  | { kind: 'esptool'; requestPort: typeof requestSerialPort; createClient: typeof createEsptoolClient }
  | { kind: 'espstub'; openImage(file: File): Promise<LocalImage>; parseTable: (bytes: Uint8Array) => PartitionTableEntry[] | undefined; uartBaudRates: readonly number[]; requestPort: typeof requestSerialPort; inspect: InspectBoard };

export const deviceBackend: DeviceBackend = {
  kind: 'esptool',
  requestPort: requestSerialPort,
  createClient: createEsptoolClient,
};
