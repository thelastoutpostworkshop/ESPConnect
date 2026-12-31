import { readFilesystem } from '../../ESPStub/client/src/filesystem';
import { blockSize } from '../../ESPStub/client/src/fs-types';
import type { PartitionTableEntry } from '../src/types/partitions';

const volumes = {
  fatfs: { label: 'FATFS', subtype: 0x81 },
  spiffs: { label: 'SPIFFS', subtype: 0x82 },
  littlefs: { label: 'LittleFS', subtype: 0x83 },
};

// A standalone volume has no partition type to rely on. Validate the complete
// tree, including file chains, before exposing a single local partition at zero.
export async function standaloneVolume(bytes: Uint8Array): Promise<PartitionTableEntry | undefined> {
  const volume = await readFilesystem(bytes.length, async block =>
    bytes.subarray(block * blockSize, (block + 1) * blockSize), [], undefined, true);
  const { format, status, version, fatBits } = volume;
  if (format === 'unknown' || (status !== 'ok' && status !== 'empty')) return;
  return {
    ...volumes[format], type: 1, offset: 0, size: bytes.length, detectedFilesystem: format,
    diskVersion: version, fatBits,
  };
}
