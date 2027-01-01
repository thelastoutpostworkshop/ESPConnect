import type { InspectionResult, LocalImage } from '../services/deviceBackend';
import { fitsFlash, imageChipId, sectorSize } from './flashProgram';

export type ExecutableImage = Extract<LocalImage, { kind: 'executable' }>;
export type ImageCompatibility = ReturnType<typeof imageCompatibility>;

function revisionOf({ majorVersion, minorVersion }: InspectionResult['metadata']) {
  if (majorVersion == null || minorVersion == null || !Number.isInteger(majorVersion) ||
      !Number.isInteger(minorVersion) || majorVersion < 0 || minorVersion < 0 || minorVersion >= 100) return;
  return 100 * majorVersion + minorVersion;
}

// These stable, untranslated labels are emitted by both securityInfo builders.
// A missing or conflicting fact must never count as a disabled restriction.
function disabled(board: InspectionResult, label: string) {
  const facts = board.esp.securityFacts.filter(item => item.label === label);
  return facts.length === 1 ? facts[0].value === 'disabled' : undefined;
}

// Only use parsed metadata and a snapshot from the inspector. No reads or writes.
// Re-run on the second port selection before staging any image in Flash Tools.
export function imageCompatibility(image: ExecutableImage, board: InspectionResult) {
  const { binary, bytes } = image;
  const { esp, table, flashBytes } = board;
  const programmer = board.reader?.programmer;
  const capacity = binary.sizeMiB == null ? undefined : binary.sizeMiB * 1024 * 1024;
  const revision = revisionOf(board.metadata);
  const target = esp.chipId == null ? undefined : esp.chipId === binary.id;
  // Old ESP32 images predate the 16-bit full revision fields and store a major revision.
  const minimum = binary.minRevision || (binary.id === 0 ? bytes[14] * 100 : 0);
  const maximum = binary.maxRevision && binary.maxRevision !== 0xffff ? binary.maxRevision : undefined;
  const legacyUnknown = !binary.minRevision && binary.id !== 0 && !!bytes[14];
  const checks = {
    target,
    flash: capacity && flashBytes ? capacity <= flashBytes && bytes.length <= flashBytes : undefined,
    revision: !target || revision == null || legacyUnknown ? undefined
      : revision >= minimum && (maximum == null || revision <= maximum),
    integrity: binary.integrity === 'unchecked' ? undefined
      : binary.integrity === 'valid' && binary.imageBytes === bytes.length,
    application: binary.role === 'application' && imageChipId(bytes) === binary.id,
    encryption: disabled(board, 'Flash Encryption'),
    secureBoot: disabled(board, 'Secure Boot'),
    writer: !!programmer && programmer.chipId === esp.chipId && programmer.capacity === flashBytes,
  };
  const slots = table.status !== 'ok' ? [] : table.entries.filter(p => p.type === 0).map(p => {
    const appType = p.subtype === 0 || (p.subtype >= 0x10 && p.subtype <= 0x20);
    const valid = appType && !p.encrypted && !p.readOnly && p.offset >= table.tableOffset + sectorSize &&
      p.offset % 0x10000 === 0 && p.size % sectorSize === 0 && fitsFlash(p.offset, p.size, flashBytes ?? 0) &&
      !table.entries.some(other => other !== p && other.offset < p.offset + p.size && p.offset < other.offset + other.size);
    const status = !valid ? 'unavailable' : bytes.length <= p.size ? 'fits' : 'small';
    return { label: p.label, offset: p.offset, size: p.size, status };
  });
  const offsets = Object.values(checks).every(value => value === true)
    ? slots.filter(slot => slot.status === 'fits').map(slot => slot.offset) : [];
  return {
    checks, slots, offsets, chip: esp.chipName, revision, minimum, maximum, capacity, flashBytes,
    trailing: Math.max(0, bytes.length - binary.imageBytes),
  };
}
