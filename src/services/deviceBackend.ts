import type { ApplicationInspection } from '../types/app-partitions';
import type { ChipMetadata } from './chipMetadata/types';
import { createEsptoolClient, requestSerialPort, type ConnectHandshakeResult } from './esptoolClient';

// A reader keeps the chosen port and verified identity between short sessions.
// Closing it cancels the current operation and waits for the port to be released.
export interface InspectionReader {
  readApplications(): Promise<ApplicationInspection>;
  close(): Promise<void>;
}

export interface InspectionResult {
  reader: InspectionReader | null;
  esp: ConnectHandshakeResult;
  metadata: ChipMetadata;
  flashId: number;
  flashBytes: number | undefined;
  table:
    | {
        status: 'ok';
        tableOffset: number;
        entries: Array<{ label: string; type: number; subtype: number; offset: number; size: number }>;
      }
    | { status: 'unavailable'; reason: 'not-found' | 'invalid' };
}

export type InspectS3 = (
  port: SerialPort,
  signal: AbortSignal,
  log: (message: string) => void,
) => Promise<InspectionResult>;

// Select one implementation before the port picker opens. A failed inspection
// must never retry on a different backend.
export type DeviceBackend =
  | { kind: 'esptool'; requestPort: typeof requestSerialPort; createClient: typeof createEsptoolClient }
  | { kind: 'espstub'; requestPort: typeof requestSerialPort; inspect: InspectS3 };

export const deviceBackend: DeviceBackend = {
  kind: 'esptool',
  requestPort: requestSerialPort,
  createClient: createEsptoolClient,
};
