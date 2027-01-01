import type { LocalImage } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import type { EspBinary } from './espBinary';
import { hex } from './firmware';
import { imageHealth } from './imageHealth';
import { fitsFlash } from './flashProgram';
import { crc32, storeZip } from './partitionArchive';
import { PARTITION_CSV_HEADER } from './partitionCsv';

const encoder = new TextEncoder();
type Source = Exclude<LocalImage, { kind: 'bundle' }>;
type FileData = { name: string; bytes: Uint8Array };

async function sha256(bytes: Uint8Array) {
  if (!globalThis.crypto?.subtle) return null;
  try {
    const view = bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length) : bytes.slice();
    const digest = await crypto.subtle.digest('SHA-256', view);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

// Use explicit fields throughout. Descriptors, evidence strings, file names,
// partition labels and NVS data can all contain user-controlled private text.
function executable(binary: EspBinary) {
  const { id, target, role, entry, mode, frequency, sizeMiB, minRevision, maxRevision,
    imageBytes, integrity, checksumOk, paddingOk, sha256: appendedHash } = binary;
  return {
    id, target, role, entry, mode, frequency, sizeMiB, minRevision, maxRevision,
    imageBytes, integrity, checksumOk, paddingOk, appendedHash,
    segments: binary.segments.map(({ offset, length, address }) => ({ offset, length, address })),
  };
}

function partition(p: PartitionTableEntry) {
  const { type, subtype, offset, size, detectedFilesystem, diskVersion, fatBits } = p;
  return {
    type, subtype, offset, size, encrypted: !!p.encrypted, readOnly: !!p.readOnly,
    detectedFilesystem, diskVersion, fatBits,
  };
}

type PartitionReport = ReturnType<typeof partition> & {
  coverage: 'layout' | 'complete' | 'partial' | 'missing';
  available?: number;
  file?: string;
  sha256?: string | null;
  crc32?: string;
  binary?: ReturnType<typeof executable>;
};

// ESP-IDF does not support quoted CSV fields. Decline ambiguous names and
// spreadsheet formulas instead of silently changing the layout.
export function layoutCsv(entries: PartitionTableEntry[]): string | undefined {
  if (!entries.length) return;
  const lines = [PARTITION_CSV_HEADER];
  for (const { label, type, subtype, offset, size, encrypted, readOnly } of entries) {
    if (!label || label !== label.trim() || encoder.encode(label).length > 16 ||
        /^[=+@#-]|[\p{Cc}\p{Cf}\p{Zl}\p{Zp},";$]/u.test(label)) return;
    const flags = [encrypted && 'encrypted', readOnly && 'readonly'].filter(Boolean).join(':');
    const kind = type === 0 ? 'app' : type === 1 ? 'data' : hex(type);
    lines.push([label, kind, hex(subtype), hex(offset), hex(size), flags].join(','));
  }
  return lines.join('\n') + '\n';
}

export async function inspectExports(image: Source, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { bytes, kind } = image;
  const entries = kind === 'backup' ? image.table.entries : kind === 'table' ? image.entries : [];
  const partitions: PartitionReport[] = [];
  const files: (FileData & { crc?: number })[] = [];
  const apps: (FileData & { offset: number; target?: string })[] = [];
  function addApp(binary: EspBinary, offset: number, source: Uint8Array) {
    if (binary.integrity !== 'valid' || binary.role !== 'application') return;
    apps.push({ offset, target: binary.target, name: 'app-' + hex(offset) + '.bin',
      bytes: source.subarray(0, binary.imageBytes) });
  }
  const hash = await sha256(bytes);
  signal?.throwIfAborted();
  const health = kind === 'backup' ? await imageHealth(image) : undefined;
  signal?.throwIfAborted();
  if (kind === 'executable' && image.binary.imageBytes < bytes.length) addApp(image.binary, 0, bytes);
  for (const entry of entries) {
    const { offset, size } = entry;
    const row: PartitionReport = { ...partition(entry), coverage: 'layout' };
    partitions.push(row);
    if (kind !== 'backup') continue;
    const complete = fitsFlash(offset, size, bytes.length);
    const slice = bytes.subarray(offset, offset + size);
    row.available = slice.length;
    row.coverage = complete ? 'complete' : slice.length ? 'partial' : 'missing';
    if (complete) {
      row.file = 'partition-' + hex(offset) + '.bin';
      row.sha256 = await sha256(slice);
      signal?.throwIfAborted();
      const crc = row.sha256 ? undefined : crc32(slice);
      if (crc != null) row.crc32 = crc.toString(16).padStart(8, '0');
      files.push({ name: row.file, bytes: slice, crc });
    }
    // A merged image can end at a valid application digest before the slot ends.
    const binary = health?.apps.find(a => a.p.offset === offset)?.binary;
    if (!binary) continue;
    row.binary = executable(binary);
    addApp(binary, offset, slice);
  }
  const boot = kind === 'backup' ? image.boot : undefined;
  const records = kind === 'backup' || kind === 'ota' ? image.records : undefined;
  const report = {
    schema: 'espconnect.image.v1', kind, size: bytes.length, sha256: hash,
    partial: kind === 'backup' ? (image.partial === true || files.length < entries.length) : undefined,
    tableOffset: kind === 'backup' ? image.table.tableOffset : undefined,
    tableChecksum: kind === 'backup' ? image.table.checksum : undefined,
    boot: boot && { offset: boot.offset, target: boot.target, entry: boot.entry, segments: boot.segments },
    health: health && {
      loader: health.loader && executable(health.loader),
      expectedAppOffset: health.expected?.offset, conflictingTargets: health.conflict, otaSelection: health.ota.status,
    },
    partitions,
    binary: kind === 'executable' ? executable(image.binary) : undefined,
    format: kind === 'filesystem' ? image.format : undefined,
    nvsKeyCount: kind === 'nvs' ? image.nvsKeys?.length : undefined,
    ota: records?.map(({ sequence, state, checksum }) => ({ sequence, state, checksum })),
  };
  return { report, files, apps, csv: layoutCsv(entries) };
}

export type ImageExports = Awaited<ReturnType<typeof inspectExports>>;
type Report = ImageExports['report'];

export function exportZip({ files, report }: ImageExports) {
  if (!files.length) throw RangeError('No complete partitions');
  const flash_files = Object.fromEntries(report.partitions.filter(p => p.file).map(p => [hex(p.offset), p.file]));
  const manifest = JSON.stringify({ flash_files, inspection: report }, null, 2);
  return storeZip([...files, { name: 'flasher_args.json', bytes: encoder.encode(manifest) }]);
}

export function textReport(report: Report, t: (key: string) => string) {
  const kind = { backup: 'exportUx.backup', table: 'firmwareUx.table', nvs: 'navigation.nvs',
    ota: 'imageLab.ota', filesystem: 'binaryUx.volume', executable: 'binaryUx.generic' };
  const lines = [
    'ESPConnect · ' + t('imageUx.info'), t(kind[report.kind]),
    t('partitions.table.size') + '  ' + report.size + ' B', 'SHA-256  ' + (report.sha256 ?? t('binaryUx.unchecked')),
  ];
  const describe = (b: ReturnType<typeof executable>) => {
    lines.push('  ' + [t('binaryUx.' + b.role), b.target ?? hex(b.id), b.imageBytes + ' B', t('binaryUx.' + b.integrity)].join(' · '),
      '  ' + t('apps.details.entry') + '  ' + hex(b.entry) + ' · ' + t('apps.details.segments') + '  ' + b.segments.length);
  };
  if (report.partial) lines.push(t('exportUx.partial'));
  if (report.format) lines.push(t('filesystem.inspection.format') + '  ' + report.format);
  if (report.nvsKeyCount != null) lines.push(t('exportUx.keys') + '  ' + report.nvsKeyCount);
  if (report.ota?.length) {
    lines.push(t('imageLab.ota'));
    report.ota.forEach((r, i) => lines.push(['#' + i, r.sequence, r.state, 'CRC32 ' + r.checksum].join(' · ')));
  }
  if (report.binary) {
    const b = report.binary;
    describe(b);
    if (b.mode) lines.push(t('binaryUx.flashMode') + '  ' + b.mode);
    if (b.frequency) lines.push(t('binaryUx.frequency') + '  ' + b.frequency + ' MHz');
    if (b.sizeMiB) lines.push(t('binaryUx.flashSize') + '  ' + b.sizeMiB + ' MiB');
    lines.push(t('binaryUx.checksum') + '  ' + t(b.checksumOk ? 'binaryUx.match' : 'binaryUx.mismatch'));
    lines.push('SHA-256  ' + t('binaryUx.' + b.appendedHash));
    lines.push('', [t('binaryUx.fileOffset'), t('binaryUx.address'), t('partitions.table.size')].join(' · '));
    for (const s of b.segments) lines.push([hex(s.offset), hex(s.address), s.length + ' B'].join(' · '));
  }
  if (report.boot) lines.push(t('imageUx.boot') + '  ' + hex(report.boot.offset) + ' · ' + report.boot.target);
  if (report.health) {
    const { loader, expectedAppOffset, conflictingTargets } = report.health;
    if (loader) describe(loader);
    if (conflictingTargets) lines.push(t('imageLab.conflict'));
    lines.push(t('imageLab.expected') + '  ' + (expectedAppOffset == null ? t('apps.unknown') : hex(expectedAppOffset)));
    lines.push(t('imageLab.prediction'));
  }
  if (report.tableOffset != null) lines.push(t('firmwareUx.table') + '  ' + hex(report.tableOffset) + ' · ' +
    t(report.tableChecksum === 'valid' ? 'imageUx.checked' : 'imageUx.unchecked'));
  if (report.partitions.length) {
    lines.push('', t('navigation.partitions') + '  ' + report.partitions.length);
    lines.push(['offset', 'type', 'subtype', 'size'].map(key => t('partitions.table.' + key)).join(' · '));
  }
  for (const p of report.partitions) {
    const size = (p.available == null ? '' : p.available + '/') + p.size + ' B';
    lines.push([hex(p.offset), hex(p.type), hex(p.subtype), size, p.detectedFilesystem,
      p.encrypted && 'encrypted', p.readOnly && 'readonly'].filter(Boolean).join(' · '));
    if (p.sha256) lines.push('  SHA-256  ' + p.sha256);
    if (p.crc32) lines.push('  CRC32  ' + p.crc32);
    if (p.binary) describe(p.binary);
  }
  return lines.join('\n') + '\n';
}
