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
  await expect(inspect(backup.subarray(0, 0x11000))).rejects.toThrow('Invalid partition table');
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
