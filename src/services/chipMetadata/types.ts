/** Values available even when the chip has no register-based metadata decoder. */
export interface ChipIdentity {
  readonly chipName?: string | null;
  readonly chipRevision?: number | null;
  macAddr?(): number[];
}

export interface RegisterReader extends ChipIdentity {
  readRegister(address: number): Promise<number>;
}

export interface ChipMetadata {
  variant?: string;
  description: string | undefined;
  features: string[] | undefined;
  crystalFreq: number | undefined;
  macAddress: string | undefined;
  pkgVersion: number | undefined;
  chipRevision: number | undefined;
  majorVersion: number | undefined;
  minorVersion: number | undefined;
  flashVendor: string | undefined;
  psramVendor: string | undefined;
  flashCap: number | undefined;
  psramCap: number | undefined;
  blockVersionMajor: number | undefined;
  blockVersionMinor: number | undefined;
}
