import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { InspectionReader, OfflineImage } from '../services/deviceBackend';
import { inspectEspBinary } from '../utils/espBinary';
import { unpackImages } from '../utils/imageBundle';
import { exportZip, inspectExports, layoutCsv, textReport } from '../utils/imageExports';

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const string = (data: Uint8Array) => new TextDecoder().decode(data);
const secret = 'aa:bb:cc:dd:ee:ff';
const entry = { label: 'private', type: 1, subtype: 2, offset: 0x9000, size: 4096, encrypted: true, readOnly: true };
const app = { label: 'private-app', type: 0, subtype: 0, offset: 0x10000, size: 8192 };
const fs = { label: 'private-fs', type: 1, subtype: 0x82, offset: 0x12000, size: 4096 };
const reader: Pick<InspectionReader, 'readApplications'> = {
  async readApplications() { return { apps: [], ota: { status: 'absent' } }; },
};

function fixture(end = 0x13000): OfflineImage {
  // Use a view with bytes outside the selected file to catch incorrect hashing or slicing.
  const bytes = new Uint8Array(0x13020).fill(255).subarray(16, 0x13010);
  const body = bytes.subarray(app.offset, app.offset + 304).fill(0);
  body.set([0xe9, 1, 2, 0x2f]);
  body[12] = 5;
  body[23] = 1;
  const view = new DataView(body.buffer, body.byteOffset, body.length);
  view.setUint32(28, 256, true);
  view.setUint32(32, 0xabcd5432, true);
  body.set(new TextEncoder().encode(secret), 80);
  body[303] = body.subarray(32, 288).reduce((xor, byte) => xor ^ byte, 0xef);
  bytes.set(createHash('sha256').update(body).digest(), app.offset + 304);
  bytes.set(new TextEncoder().encode(secret), entry.offset);
  return {
    kind: 'backup', name: 'private-backup.bin', flashBytes: 0x400000, bytes: bytes.subarray(0, end), reader: reader as InspectionReader,
    table: { status: 'ok', tableOffset: 0x8000, checksum: 'valid', entries: [entry, app, fs] },
  };
}

it('hashes only the actual image and complete slots, extracting the exact app including its appended digest', async () => {
  const source = fixture();
  const before = digest(source.bytes);
  const { apps, report } = await inspectExports(source);
  expect(report).toMatchObject({ size: source.bytes.length, sha256: before, partial: false });
  const appBytes = source.bytes.subarray(app.offset, app.offset + 336);
  expect(report.partitions[1]).toMatchObject({ sha256: digest(source.bytes.subarray(app.offset, fs.offset)),
    binary: { role: 'application', integrity: 'valid', imageBytes: 336 } });
  expect(report.health).toMatchObject({ expectedAppOffset: app.offset, conflictingTargets: false });
  expect(apps).toHaveLength(1);
  expect(apps[0].bytes).toEqual(appBytes);
  expect(digest(source.bytes)).toBe(before);
});

it('round-trips a partial ZIP through Open image without fabricating missing bytes', async () => {
  const image = fixture(app.offset + 336);
  const result = await inspectExports(image);
  expect(result.report.partial).toBe(true);
  expect(result.report.partitions.map(p => p.coverage)).toEqual(['complete', 'partial', 'missing']);
  expect(result.apps[0].bytes.length).toBe(336);
  const zip = exportZip(result);
  expect(string(zip)).toContain('"sha256": "' + result.report.partitions[0].sha256 + '"');
  const parts = await unpackImages([new File([zip], 'partitions.zip')]);
  expect(parts).toHaveLength(1);
  expect(parts[0].offset).toBe(entry.offset);
  expect(new Uint8Array(await parts[0].file.arrayBuffer())).toEqual(image.bytes.slice(entry.offset, entry.offset + entry.size));
});

it('skips truncated, encrypted, or corrupt apps and never exports an empty archive', async () => {
  const truncated = fixture(app.offset + 335);
  expect((await inspectExports(truncated)).apps).toEqual([]);
  const encrypted = fixture();
  encrypted.table.entries[1] = { ...app, encrypted: true };
  expect((await inspectExports(encrypted)).apps).toEqual([]);
  const corrupt = fixture();
  corrupt.bytes[app.offset + 320] ^= 1;
  expect((await inspectExports(corrupt)).apps).toEqual([]);
  const empty = await inspectExports(fixture(entry.offset));
  expect(() => exportZip(empty)).toThrow();
});

it('keeps private text, filenames, labels and NVS values out of both report formats', async () => {
  const source = fixture();
  const selection: Pick<InspectionReader, 'readApplications'> = {
    async readApplications() {
      return { apps: [], ota: { status: 'selected', offset: app.offset, slotLabel: secret, sequence: 1 } };
    },
  };
  source.reader = selection as InspectionReader;
  const { bytes, flashBytes, name } = source;
  const binary = (await inspectEspBinary(bytes.subarray(app.offset)))!;
  expect(binary.project).toBe(secret);
  const results = [
    await inspectExports(source),
    await inspectExports({ kind: 'executable', bytes: bytes.subarray(app.offset), flashBytes, name, binary }),
    await inspectExports({ kind: 'nvs', bytes, flashBytes, name, reader: source.reader, entry,
      nvsKeys: [{ namespace: 'private', key: 'private', type: 'string', value: secret }] }),
  ];
  expect(results[1].apps[0].bytes).toEqual(bytes.subarray(app.offset, app.offset + 336));
  expect(results[2].report.nvsKeyCount).toBe(1);
  for (const { report } of results) {
    const text = textReport(report, key => key);
    expect(text).toContain(report.sha256!);
    expect(text + JSON.stringify(report)).not.toMatch(/private|aa:bb:cc:dd:ee:ff/);
  }
});

it('exports ESP-IDF CSV with flags, rejects ambiguous names and treats a standalone table as layout only', async () => {
  const { bytes, name, flashBytes, table: { entries } } = fixture();
  const result = await inspectExports({ kind: 'table', name, flashBytes, bytes, entries });
  expect(result.files).toHaveLength(0);
  expect(result.report.partitions.every(p => p.coverage === 'layout')).toBe(true);
  expect(result.csv).toBe([
    '# Name,Type,SubType,Offset,Size,Flags',
    'private,data,0x2,0x9000,0x1000,encrypted:readonly',
    'private-app,app,0x0,0x10000,0x2000,',
    'private-fs,data,0x82,0x12000,0x1000,',
    '',
  ].join('\n'));
  for (const label of ['=SUM(A1)', '#hidden', ' line', 'a,b', 'a\nb', '-1', '12345678901234567']) {
    expect(layoutCsv([{ ...entry, label }])).toBeUndefined();
  }
});

it('supports cancellation and keeps non-hash exports usable without Web Crypto', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(inspectExports(fixture(), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  vi.stubGlobal('crypto', undefined);
  try {
    const result = await inspectExports(fixture());
    expect(result.report.sha256).toBeNull();
    expect(result.report.partitions[0].crc32).toMatch(/^[0-9a-f]{8}$/);
    expect(result.apps).toEqual([]);
    expect(result.files).toHaveLength(3);
  } finally {
    vi.unstubAllGlobals();
  }
});
