import { crc32 } from 'node:zlib';
import { layoutCsv } from '../src/utils/imageExports';
import { imageHealth } from '../src/utils/imageHealth';
import { espCrc32 } from '../../ESPStub/client/src/crc32';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { inspectEspBinary } from '../src/utils/espBinary';
import { createFatfs } from './espstubFatfs';
import { openImage } from './offlineImage';

const inspect = (data: Uint8Array) => openImage(new File([new Uint8Array(data)], 'bootloader.bin'));

// A deliberately unaligned view, with a four-byte segment following the
// descriptor. The digest covers the header, segments, padding and checksum.
function firmware(hash = true) {
  const bytes = Buffer.alloc(hash ? 337 : 305).subarray(1);
  bytes.set([0xe9, 2, 2, 0x2f]);
  bytes.writeUInt16LE(23, 12);
  bytes[23] = Number(hash);
  bytes.writeUInt32LE(256, 28);
  bytes.writeUInt32LE(0xabcd5432, 32);
  bytes.write('5.5.5', 144);
  bytes.writeUInt32LE(0x40800000, 288);
  bytes.writeUInt32LE(4, 292);
  bytes.set([1, 2, 3, 4], 296);
  bytes[303] = bytes.subarray(32, 288).reduce((xor, b) => xor ^ b, 0xef ^ 4);
  if (hash) bytes.set(createHash('sha256').update(bytes.subarray(0, 304)).digest(), 304);
  return bytes;
}

it('reads the descriptor and both segments even when most metadata is blank', async () => {
  const bytes = firmware();
  expect(await inspectEspBinary(bytes)).toMatchObject({
    role: 'application', project: '', built: '', version: '', idf: '5.5.5', target: 'ESP32-C5',
    segments: [{ offset: 32, length: 256 }, { offset: 296, address: 0x40800000, length: 4 }],
    integrity: 'valid', checksumOk: true, sha256: 'valid', imageBytes: 336,
  });
  const padded = Buffer.concat([bytes, Buffer.alloc(0x9000)]);
  padded.set([0xaa, 0x50], 0x8000);
  expect(await inspect(padded)).toMatchObject({
    kind: 'executable', binary: { role: 'application', imageBytes: 336, integrity: 'valid' },
  });
});

it('checks checksum, padding and optional digest independently', async () => {
  const bytes = firmware();
  bytes[335] ^= 1;
  expect(await inspectEspBinary(bytes)).toMatchObject({ checksumOk: true, sha256: 'invalid', integrity: 'invalid' });
  const plain = firmware(false);
  expect(await inspectEspBinary(plain)).toMatchObject({ sha256: 'absent', integrity: 'valid' });
  plain[302] = 1;
  expect(await inspectEspBinary(plain)).toMatchObject({ paddingOk: false, checksumOk: true, integrity: 'invalid' });
  plain[302] = 0;
  plain[299] ^= 1;
  expect(await inspectEspBinary(plain)).toMatchObject({ paddingOk: true, checksumOk: false, integrity: 'invalid' });
});

it('rejects malformed, truncated and oversized segments before using their offsets', async () => {
  const bytes = firmware();
  for (const size of [0, 23, 31, 295, 299, 303, 335]) {
    await expect(inspectEspBinary(bytes.subarray(0, size))).resolves.toBeUndefined();
  }
  for (const [offset, value] of [[0, 0], [1, 0], [1, 17], [23, 2], [292, 3], [295, 255]]) {
    const bad = Buffer.from(bytes);
    bad[offset] = value;
    await expect(inspectEspBinary(bad)).resolves.toBeUndefined();
  }
  await expect(inspect(bytes.subarray(0, 303))).rejects.toThrow('incomplete');
});

it('keeps an unknown chip ID and does not infer the role from the filename', async () => {
  const bytes = firmware(false);
  bytes.writeUInt16LE(0x1234, 12);
  bytes.copyWithin(36, 32, 36);
  bytes.fill(0, 32, 36);
  expect(await inspect(bytes)).toMatchObject({
    kind: 'executable', binary: { target: undefined, id: 0x1234, role: 'generic', integrity: 'valid' },
  });
});

it('validates descriptor text before showing it', async () => {
  for (const value of [Buffer.from([0xff]), Buffer.from([27]), Buffer.alloc(32, 65)]) {
    const bytes = firmware();
    bytes.set(value, 80);
    expect(await inspectEspBinary(bytes)).toMatchObject({ role: 'generic', project: '' });
  }
});

it('finds C5 backup metadata and a valid later table after incidental partition magic', async () => {
  const backup = Buffer.alloc(0x20000, 255);
  backup.set(firmware(), 0x2000);
  backup.set([0xaa, 0x50], 0x8000);
  const row = Buffer.alloc(32);
  row.set([0xaa, 0x50]);
  row.writeUInt32LE(0x10000, 4);
  row.writeUInt32LE(0x10000, 8);
  row.write('factory', 12);
  backup.set(row, 0x9000);
  backup.set(firmware(), 0x10000);
  const image = await inspect(backup);
  if (image.kind !== 'backup') throw Error('Expected backup');
  expect(image.table.tableOffset).toBe(0x9000);
  expect(image.boot).toMatchObject({ target: 'ESP32-C5', offset: 0x2000 });
  expect((await image.reader.readApplications()).apps[0]).toMatchObject({ valid: true, idfVersion: '5.5.5' });
  const cut = await inspect(backup.subarray(0, 0x11000));
  if (cut.kind !== 'backup') throw Error('Expected partial backup');
  expect(cut.partial).toBe(true);
  expect((await cut.reader.readApplications()).apps).toEqual([]);
  await expect(cut.reader.readFlash({ mode: 'regions', ranges: [{ offset: 0x10000, length: 65536 }],
    signal: new AbortController().signal, fromTable: true, onProgress: () => {} })).rejects.toThrow('Invalid range');
  const stale = Buffer.from(backup);
  stale.set(row, 0x8000);
  stale.writeUInt32LE(0x20000, 0x8008);
  expect(await inspect(stale)).toMatchObject({ kind: 'backup', partial: true, table: { tableOffset: 0x8000 } });
  backup.set(row, 0x9020);
  await expect(inspect(backup)).rejects.toThrow('Invalid partition table');
});

it('does not confuse file data inside FAT with a broken backup', async () => {
  const fat = createFatfs(0x20000, 12);
  fat.set([0xaa, 0x50], 0x8000);
  expect(await inspect(fat)).toMatchObject({ kind: 'filesystem', format: 'fatfs' });
});

it('distinguishes project names from payload hints and ignores unrelated trailers', async () => {
  const bytes = firmware(false);
  bytes.writeUInt16LE(102, 15);
  bytes.writeUInt16LE(201, 17);
  const trailer = Buffer.concat([bytes, Buffer.from('Tasmota')]);
  expect(await inspectEspBinary(trailer)).toMatchObject({ minRevision: 102, maxRevision: 201, identity: { source: 'framework' } });
  bytes.write('Arduino Tasmota32c5', 200);
  expect((await inspectEspBinary(bytes))?.identity).toMatchObject({ family: 'Tasmota', source: 'hint' });
  bytes.write('ESPHome', 80);
  expect((await inspectEspBinary(bytes))?.identity).toMatchObject({ family: 'ESPHome', source: 'descriptor' });
});

it('reopens exported CSV with application offsets and data protection flags intact', async () => {
  const entries = [
    { label: 'private', type: 1, subtype: 2, offset: 0x9000, size: 4096, encrypted: true, readOnly: true },
    { label: 'app', type: 0, subtype: 0, offset: 0x10000, size: 8192 },
    { label: 'fs', type: 1, subtype: 0x82, offset: 0x12000, size: 4096 },
  ];
  const file = new File([layoutCsv(entries)!], 'partitions.csv');
  expect(await openImage(file)).toMatchObject({ kind: 'table', entries });
});

it('opens a partition-only BIN, CSV with aligned implicit offsets, and OTA records', async () => {
  const part = Buffer.alloc(4096, 255);
  part.fill(0, 0, 32);
  part.set([0xaa, 0x50, 0, 16]);
  part.writeUInt32LE(0x10000, 4);
  part.writeUInt32LE(0x100000, 8);
  expect(await inspect(part)).toMatchObject({ kind: 'table', entries: [{ offset: 65536 }] });
  const csv = (data: string) => openImage(new File([data], 'partitions.csv'));
  expect(await csv('nvs,data,nvs,,16K\napp0,app,ota_0,,1M')).toMatchObject({
    kind: 'table', entries: [{ offset: 0x9000 }, { offset: 0x10000 }],
  });
  await expect(csv('data,data,fat,0x10000,32K\napp,app,factory,0x10000,1M')).rejects.toThrow('table');
  const ota = Buffer.alloc(8192, 255);
  ota.writeUInt32LE(1);
  ota.writeUInt32LE(espCrc32(ota.subarray(0, 4)), 28);
  expect(await inspect(ota)).toMatchObject({ kind: 'ota', records: [{ sequence: 1, checksum: 'valid' }, { checksum: 'erased' }] });
});

it('opens a validated standalone NVS page and an ESP8266 ROM image', async () => {
  const page = Buffer.alloc(4096, 255);
  page.writeUInt32LE(0xfffffffe);
  page.writeUInt32LE(1, 4);
  page[8] = 0xfe;
  page.writeUInt32LE(espCrc32(page.subarray(4, 28)), 28);
  const nvs = await inspect(page);
  if (nvs.kind !== 'nvs') throw Error('Expected NVS');
  expect(await nvs.reader.readNvs(0)).toMatchObject({ status: 'ok' });
  const rom = Buffer.alloc(32);
  rom.set([0xe9, 1, 2, 0x40]);
  rom.writeUInt32LE(0x40100000, 4);
  rom.writeUInt32LE(0x40100000, 8);
  rom.writeUInt32LE(4, 12);
  rom[31] = 0xef;
  expect(await inspect(rom)).toMatchObject({ kind: 'executable', binary: { target: 'ESP8266', checksumOk: true } });
  const v2 = Buffer.alloc(68);
  v2.set([0xea, 4]);
  v2.writeUInt32LE(16, 12);
  v2.set(rom, 32);
  const crc = crc32(v2.subarray(0, 64));
  v2.writeUInt32LE(crc >= 0x80000000 ? 0xffffffff - crc : crc + 1, 64);
  expect(await inspect(v2)).toMatchObject({ binary: { integrity: 'valid' } });
  expect(await inspect(v2.subarray(0, 64))).toMatchObject({ binary: { integrity: 'unchecked' } });
  v2[16] ^= 1;
  expect(await inspect(v2)).toMatchObject({ binary: { integrity: 'invalid', checksumOk: true } });
});

it('decodes both OTA sectors, ignores aborted updates and checks each slot independently', async () => {
  const bytes = Buffer.alloc(0x30000, 255);
  const rows = [[1, 0, 0xe000, 8192], [0, 16, 0x10000, 65536], [0, 17, 0x20000, 65536]];
  rows.forEach(([type, sub, at, size], i) => {
    const row = Buffer.alloc(32);
    row.set([0xaa, 0x50, type, sub]);
    row.writeUInt32LE(at, 4);
    row.writeUInt32LE(size, 8);
    bytes.set(row, 0x8000 + i * 32);
  });
  for (const [i, at] of [0xe000, 0xf000].entries()) {
    bytes.writeUInt32LE(2 + i, at);
    bytes.writeUInt32LE(i ? 4 : 2, at + 24);
    bytes.writeUInt32LE(espCrc32(bytes.subarray(at, at + 4)), at + 28);
  }
  bytes.set(firmware(false), 0x10000);
  bytes.set(firmware(false), 0x20000);
  bytes[0x1000c] = 5;
  bytes[0x1012b] ^= 1;
  const image = await inspect(bytes);
  if (image.kind !== 'backup') throw Error('Expected backup');
  expect(image.records?.[1]).toMatchObject({ state: 'aborted', checksum: 'valid' });
  expect(await imageHealth(image)).toMatchObject({ expected: { offset: 0x20000 }, conflict: true,
    ota: { status: 'selected', sequence: 2, slotLabel: 'ota_1' },
    apps: [{ status: 'binaryUx.invalid' }, { status: 'binaryUx.valid' }] });
});
