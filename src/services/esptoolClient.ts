import type { ChipMetadata, RegisterReader } from './chipMetadata/types';
import type { SecurityFact } from './securityInfo';

export interface ConnectHandshakeResult {
  chipName: string;
  chipId?: number;
  macAddress?: string;
  securityFacts: SecurityFact[];
  flashSize?: string | null;
}

// Contracts for the simulated connection used by UI tests. Real boards use
// the ESPStub backend's InspectionReader and FlashProgrammer.
export interface StatusPayload {
  translationKey?: string;
  params?: Record<string, unknown>;
  message?: string;
  showInDialog?: boolean;
}

export interface EsptoolOptions {
  port: SerialPort;
  terminal: unknown;
  desiredBaud?: number;
  debugSerial?: boolean;
  debugLogging?: boolean;
  onStatus?: (payload: StatusPayload) => void;
}

export interface CompatibleTransport {
  baudrate: number;
  flushInput(): Promise<void>;
  disconnect(): Promise<void>;
  rawRead(signal: AbortSignal): AsyncIterable<Uint8Array>;
  writeRaw(data: Uint8Array): Promise<void>;
}

export interface ESPLoader extends RegisterReader {
  flashId(): Promise<number>;
  readFlash(offset: number, length: number, onProgress?: (packet: Uint8Array, received: number) => void): Promise<Uint8Array>;
  writeRegister(address: number, value: number): Promise<void>;
  reconnect(): Promise<void>;
  setBaudrate(baud: number): Promise<void>;
  sleep(ms: number): Promise<void>;
  hardReset(toStub: boolean): Promise<void>;
  flashData(data: ArrayBuffer, onProgress: (written: number, total: number) => void, offset: number, compress: boolean): Promise<void>;
  getFlashWriteSize?(): number;
  eraseFlash?(): Promise<void>;
  flashBegin(length: number, offset: number): Promise<void>;
  flashBlock(data: number[], sequence: number): Promise<void>;
  flashFinish(): Promise<void>;
  readonly IS_STUB?: boolean;
}

export interface EsptoolClient {
  loader: ESPLoader;
  transport: CompatibleTransport;
  connectAndHandshake(): Promise<ConnectHandshakeResult>;
  readChipMetadata(): Promise<ChipMetadata>;
  syncWithStub(): Promise<void>;
  runWithBusy<T>(fn: () => Promise<T>): Promise<T>;
  flashMd5sum(addr: number, size: number): Promise<string>;
}
