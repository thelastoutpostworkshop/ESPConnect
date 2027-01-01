import { crc32 } from './partitionArchive';
import { APP_DESCRIPTOR_LENGTH, APP_DESCRIPTOR_MAGIC, APP_IMAGE_HEADER_MAGIC } from '../constants/app';
import { imageTargetName } from './espImageTargets';

const headerBytes = 24;
const segmentHeaderBytes = 8;
const modes = ['QIO', 'QOUT', 'DIO', 'DOUT', 'FAST_READ', 'SLOW_READ'];

// The same four frequency codes have different meanings across ESP families.
// Report the header setting, never an inferred board capability.
function flashFrequency(id: number, code: number) {
  const index = [0, 1, 2, 15].indexOf(code);
  if (index < 0) return;
  if (id === 12) return [30, 20, 15, 60][index];
  if (id === 16) return [24, 16, 12, 48][index];
  if (id === 25 || id === 28) return [24, undefined, undefined, 48][index];
  if (id === 13 && code === 0) return '40 / 80';
  if ([13, 20, 23, 32].includes(id)) return [40, undefined, 20, 80][index];
  if ([0, 2, 5, 9, 18].includes(id)) return [40, 26, 20, 80][index];
}

export function espHeader(bytes: Uint8Array) {
  if (bytes.length < headerBytes || bytes[0] !== APP_IMAGE_HEADER_MAGIC ||
      bytes[1] < 1 || bytes[1] > 16 || bytes[23] > 1) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, headerBytes);
  const id = view.getUint16(12, true);
  const size = bytes[3] >> 4;
  return {
    id, target: imageTargetName(id), entry: view.getUint32(4, true), count: bytes[1],
    mode: modes[bytes[2]], frequency: flashFrequency(id, bytes[3] & 15),
    sizeMiB: size <= 7 ? 2 ** size : undefined,
    // esp_image_header_t uses major * 100 + minor for full chip revisions.
    minRevision: view.getUint16(15, true), maxRevision: view.getUint16(17, true),
    hasHash: bytes[23] === 1,
  };
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

// Keep the same NUL, UTF-8 and control character checks as the live reader.
// Empty fields are legitimate in reproducible builds.
function field(data: Uint8Array) {
  const end = data.indexOf(0);
  if (end === -1) return;
  try {
    const value = utf8.decode(data.subarray(0, end));
    if (!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return value.trim();
  } catch {
    return;
  }
}

export function appDescriptor(first: Uint8Array) {
  if (first.length < APP_DESCRIPTOR_LENGTH ||
      new DataView(first.buffer, first.byteOffset, 4).getUint32(0, true) !== APP_DESCRIPTOR_MAGIC) return;
  const version = field(first.subarray(16, 48));
  const projectName = field(first.subarray(48, 80));
  const time = field(first.subarray(80, 96));
  const date = field(first.subarray(96, 112));
  const idfVersion = field(first.subarray(112, 144));
  if (version === undefined || projectName === undefined || time === undefined ||
      date === undefined || idfVersion === undefined) return;
  return { version, projectName, time, date, idfVersion };
}

// ESP-IDF puts either descriptor at the beginning of segment zero. The
// bootloader descriptor has an 80-byte layout, with a single-byte magic.
function describe(first: Uint8Array) {
  const app = appDescriptor(first);
  if (app) return {
    role: 'application' as const, project: app.projectName, version: app.version,
    built: [app.date, app.time].filter(Boolean).join(' '), idf: app.idfVersion,
  };
  if (first.length >= 80 && first[0] === 0x50 && first[1] === 0 && first[2] === 0 &&
      first.subarray(64, 80).every(b => b === 0)) {
    const idf = field(first.subarray(8, 40));
    const built = field(first.subarray(40, 64));
    if (idf !== undefined && built !== undefined) {
      const version = new DataView(first.buffer, first.byteOffset, 80).getUint32(4, true);
      return { role: 'bootloader' as const, project: '', version: String(version), built, idf };
    }
  }
  return { role: 'generic' as const, project: '', version: '', built: '', idf: '' };
}

// Treat embedded product names as hints. Never scan trailing bytes or display arbitrary nearby data.
export function firmwareIdentity(project: string, idf: string, payload: Uint8Array) {
  const patterns = [
    ['Tasmota', /\btasmota(?:32[a-z0-9_-]*)?\b/i],
    ['ESPHome', /\besphome\b/i],
    ['MicroPython', /\bmicropython\b/i],
    ['Arduino', /\b(?:arduino-esp32|arduino|arduinoloop)\b/i],
    ['ESP-IDF', /\besp-idf\b/i],
  ] as const;
  for (const [family, pattern] of patterns) {
    if (pattern.test(project)) return { family, source: 'descriptor', evidence: project };
  }
  let match: { family: string; source: string; evidence: string } | undefined;
  let rank = patterns.length as number;
  const decoder = new TextDecoder('latin1');
  for (let i = 0; i < payload.length && rank; i += 65536) {
    const window = decoder.decode(payload.subarray(i, i + 65536 + 64));
    for (let j = 0; j < rank; j++) {
      const [family, pattern] = patterns[j];
      const token = pattern.exec(window)?.[0];
      if (token) {
        rank = j;
        match = { family, source: 'hint', evidence: token.slice(0, 48) };
      }
    }
  }
  return match ?? (idf ? { family: 'ESP-IDF', source: 'framework', evidence: idf } : undefined);
}

type Validation = 'valid' | 'invalid' | 'absent' | 'unchecked';

// Works without a ROM connection, including chip IDs unknown to this build.
// Load addresses are display values and are never used to index file data.
export async function inspectEspBinary(bytes: Uint8Array) {
  const header = espHeader(bytes);
  if (!header) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const segments: { address: number; offset: number; length: number }[] = [];
  let at = headerBytes;
  for (let i = 0; i < header.count; i++) {
    if (at + segmentHeaderBytes > bytes.length) return;
    const address = view.getUint32(at, true);
    const length = view.getUint32(at + 4, true);
    at += segmentHeaderBytes;
    if (length % 4 || length >= 0x1000000 || length > bytes.length - at) return;
    segments.push({ offset: at, length, address });
    at += length;
  }
  if (!segments.some(segment => segment.length)) return;
  const bodyEnd = at + 16 - at % 16;
  const imageBytes = bodyEnd + (header.hasHash ? 32 : 0);
  if (imageBytes > bytes.length) return;
  const paddingOk = bytes.subarray(at, bodyEnd - 1).every(byte => byte === 0);
  let xor = 0xef;
  for (const { offset, length } of segments) {
    for (let i = offset; i < offset + length; ++i) xor ^= bytes[i];
  }
  const checksum = bytes[bodyEnd - 1];
  const checksumOk = xor === checksum;
  const hash = bytes.subarray(bodyEnd, imageBytes);
  let sha256: Validation = header.hasHash ? 'unchecked' : 'absent';
  if (header.hasHash && globalThis.crypto?.subtle) {
    const body = bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bodyEnd) : bytes.slice(0, bodyEnd);
    try {
      const expected = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
      sha256 = expected.every((b, i) => b === hash[i]) ? 'valid' : 'invalid';
    } catch {
      // Keep structural inspection available if the browser denies Web Crypto.
      sha256 = 'unchecked';
    }
  }
  const descriptor = describe(bytes.subarray(32, 32 + segments[0].length));
  const integrity: Validation = !checksumOk || !paddingOk || sha256 === 'invalid' ? 'invalid' :
    sha256 === 'unchecked' ? 'unchecked' : 'valid';
  return {
    identity: firmwareIdentity(descriptor.project, descriptor.idf, bytes.subarray(32, at)),
    ...header, ...descriptor, segments, imageBytes, paddingOk, checksum, checksumOk, sha256, integrity,
    appendedDigest: Array.from(hash, b => b.toString(16).padStart(2, '0')).join(''),
  };
}

export type EspBinary = NonNullable<Awaited<ReturnType<typeof inspectEspBinary>>>;

// ESP8266 ROM (v1) and second-stage (v2) images use an eight-byte common
// header. V2 carries an IROM segment before it, outside the XOR checksum.
// https://github.com/espressif/esptool/blob/master/esptool/bin_image.py
export function inspect8266(bytes: Uint8Array): EspBinary | undefined {
  const v2 = bytes[0] === 0xea && bytes[1] === 4;
  if (bytes.length < 32 || (!v2 && bytes[0] !== 0xe9)) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const segments: EspBinary['segments'] = [];
  const head = v2 ? 16 + view.getUint32(12, true) : 0;
  if (head + 8 > bytes.length || bytes[head] !== 0xe9 || head % 16) return;
  if (v2) segments.push({ address: 0, offset: 16, length: head - 16 });
  const count = bytes[head + 1];
  const entry = view.getUint32(head + 4, true);
  if (count < 1 || count > 16 || entry < 0x40000000 || entry >= 0x40400000) return;
  let at = head + 8;
  let xor = 0xef;
  for (let i = 0; i < count; i++) {
    if (at + 8 > bytes.length) return;
    const address = view.getUint32(at, true);
    const length = view.getUint32(at + 4, true);
    at += 8;
    if (!length || address < 0x3ffe0000 || address > 0x40400000 || at + length > bytes.length) return;
    segments.push({ address, offset: at, length });
    for (let j = at; j < at + length; ++j) xor ^= bytes[j];
    at += length;
  }
  const imageBytes = at + 16 - at % 16;
  if (imageBytes > bytes.length) return;
  const checksum = bytes[imageBytes - 1];
  const paddingOk = bytes.subarray(at, imageBytes - 1).every(b => !b);
  // ESP8266 v2 excludes IROM from the XOR. The SDK's outer CRC covers
  // both headers, IROM and the inner checksum (esptool/bin_image.py).
  let integrity: Validation = xor === checksum && paddingOk ? 'valid' : 'invalid';
  const hasCrc = v2 && imageBytes + 4 <= bytes.length;
  if (v2 && integrity === 'valid') {
    const crc = crc32(bytes.subarray(0, imageBytes));
    const expected = crc >= 0x80000000 ? 0xffffffff - crc : crc + 1;
    integrity = !hasCrc ? 'unchecked' : view.getUint32(imageBytes, true) === expected ? 'valid' : 'invalid';
  }
  return {
    target: 'ESP8266', id: 0x8266, role: 'generic', count: segments.length, segments, entry,
    checksum, checksumOk: xor === checksum, paddingOk, integrity,
    mode: modes[bytes[head + 2]], frequency: [40, 26, 20][bytes[head + 3] & 15] ?? ((bytes[head + 3] & 15) === 15 ? 80 : undefined),
    sizeMiB: [0.5, 0.25, 1, 2, 4, 2, 4, undefined, 8, 16][bytes[head + 3] >> 4],
    identity: firmwareIdentity('', '', bytes.subarray(8, at)), imageBytes: imageBytes + (hasCrc ? 4 : 0), version: '', project: '', built: '', idf: '',
    minRevision: 0, maxRevision: 0, hasHash: false, sha256: 'absent', appendedDigest: '',
  };
}
