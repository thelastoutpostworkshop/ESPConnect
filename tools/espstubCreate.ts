import { inspectFilesystem } from '../../ESPStub/client/src/filesystem';
import { readFilesystemSignature } from '../../ESPStub/client/src/fs-detect';
import { sectorSize } from '../src/utils/flashProgram';
import type { NewFilesystemFormat } from '../src/services/deviceBackend';
import { canCreateLittlefs, createLittlefs } from './espstubLittlefs';
import { canCreateSpiffs, createSpiffs } from './espstubSpiffs';
import { canCreateFatfs, createFatfs } from './espstubFatfs';

export function formatsForSize(size: number): NewFilesystemFormat[] {
  const formats: NewFilesystemFormat[] = [];
  if (canCreateLittlefs(size)) formats.push('littlefs20', 'littlefs21');
  if (canCreateSpiffs(size)) formats.push('spiffs');
  if (canCreateFatfs(size, 12)) formats.push('fat12');
  if (canCreateFatfs(size, 16)) formats.push('fat16');
  return formats;
}

export async function emptyFilesystem(kind: NewFilesystemFormat, offset: number, size: number) {
  if (!formatsForSize(size).includes(kind)) throw new RangeError('Unsupported format for this partition');
  const image = kind === 'spiffs' ? createSpiffs(size) :
    kind === 'littlefs20' || kind === 'littlefs21' ? createLittlefs(size, kind === 'littlefs20' ? '2.0' : '2.1') :
      createFatfs(size, kind === 'fat12' ? 12 : 16);

  // Validate both the next Connect probe and the detailed browser view before any write.
  const volume = await inspectFilesystem(image);
  const detected = await readFilesystemSignature(size, async (block, count, within = 0) => {
    const at = block * sectorSize + within;
    return image.subarray(at, at + count);
  });
  const format = volume.format;
  const actual = format === 'littlefs' ? 'littlefs' + volume.version?.replace('.', '') :
    format === 'fatfs' ? 'fat' + volume.fatBits : format;
  if (actual !== kind || image.length !== size || volume.status !== 'empty' || volume.entries.length ||
      format === 'unknown' || format !== detected.detectedFilesystem ||
      volume.version !== detected.diskVersion || volume.fatBits !== detected.fatBits) {
    throw new Error('Invalid empty filesystem');
  }

  // IS_ERASED established the original contents. Leave every unchanged sector alone.
  const writes = [];
  for (let pos = 0; pos < size; pos += sectorSize) {
    const bytes = image.subarray(pos, pos + sectorSize);
    if (bytes.some(byte => byte !== 0xff)) writes.push({ type: 'write' as const, offset: offset + pos, bytes });
  }
  if (!writes.length) throw new Error('Missing filesystem metadata');
  return { image, detected, format, writes };
}
