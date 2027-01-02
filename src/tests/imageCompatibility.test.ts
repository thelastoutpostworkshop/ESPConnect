import { describe, expect, it } from 'vitest';
import type { InspectionResult } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { buildSecurityFacts } from '../services/securityInfo';
import { inspectEspBinary } from '../utils/espBinary';
import { compareFirmware, imageCompatibility, type ExecutableImage } from '../utils/imageCompatibility';

const flashBytes = 4 * 1024 * 1024;
const slot = { type: 0, subtype: 0, offset: 0x10000, size: 0x20000, label: 'factory' };
function snapshot(entries: PartitionTableEntry[] = [slot], chipId = 5): InspectionResult {
  const securityFacts = buildSecurityFacts({ chipId, flags: 0, flashCryptCnt: 0, keyPurposes: [], apiVersion: 1 });
  return {
    esp: { chipId, chipName: chipId === 0 ? 'ESP32' : 'ESP32-C3', securityFacts },
    table: { status: 'ok', entries, tableOffset: 0x8000 },
    flashBytes, flashId: 0, transport: 'usb',
    reader: { programmer: { chipId, capacity: flashBytes } } as InspectionResult['reader'],
    metadata: { majorVersion: 1, minorVersion: 3 } as InspectionResult['metadata'],
  };
}

async function app(edit?: (bytes: Uint8Array) => void, segment = 256): Promise<ExecutableImage> {
  const bytes = new Uint8Array(48 + segment);
  bytes.set([0xe9, 1, 2, 0x20]);
  bytes[12] = 5;
  const view = new DataView(bytes.buffer);
  view.setUint32(28, segment, true);
  view.setUint32(32, 0xabcd5432, true);
  bytes[bytes.length - 1] = bytes.subarray(32, 32 + segment).reduce((v, b) => v ^ b, 0xef);
  edit?.(bytes);
  return { kind: 'executable', binary: (await inspectEspBinary(bytes))!, bytes, name: 'app.bin', flashBytes: bytes.length };
}

describe('board compatibility', () => {
  it('offers only valid app slots that fit the complete image', async () => {
    const image = await app(undefined, 8192);
    const board = snapshot([
      slot, { ...slot, offset: 0x30000, size: 4096 }, { ...slot, offset: 0x40000, encrypted: true },
      { ...slot, offset: 0x60000, readOnly: true }, { ...slot, type: 1, offset: 0x80000 },
      { ...slot, offset: 0xa0000, subtype: 0x11, label: 'app1' },
    ]);
    const { slots, offsets } = imageCompatibility(image, board);
    expect(slots.map(row => row.status)).toEqual(['fits', 'small', 'unavailable', 'unavailable', 'fits']);
    expect(offsets).toEqual([slot.offset, 0xa0000]);
  });

  it('blocks a changed device, a smaller capacity, an absent writer or a missing partition table', async () => {
    const image = await app();
    const first = snapshot();
    expect(imageCompatibility(image, first).offsets).toEqual([slot.offset]);
    expect(imageCompatibility(image, snapshot([slot], 9)).offsets).toEqual([]);
    expect(imageCompatibility(image, { ...first, flashBytes: flashBytes / 2 }).checks.flash).toBe(false);
    expect(imageCompatibility(image, { ...first, reader: null }).offsets).toEqual([]);
    expect(imageCompatibility(image, { ...first, table: { status: 'unavailable', reason: 'invalid' } }).offsets).toEqual([]);
  });

  it('rejects overlapping, out-of-bounds and misaligned partitions', async () => {
    const image = await app();
    for (const entries of [
      [slot, { ...slot, type: 1, offset: 0x20000 }], [{ ...slot, offset: flashBytes }],
      [{ ...slot, offset: 0x11000 }], [{ ...slot, offset: 0 }], [{ ...slot, subtype: 0x42 }],
    ]) expect(imageCompatibility(image, snapshot(entries)).offsets).toEqual([]);
  });

  it('uses inclusive full revisions, unbounded maxima and legacy ESP32 minimums', async () => {
    const image = await app(bytes => bytes.set([103, 0, 103, 0], 15));
    const board = snapshot();
    expect(imageCompatibility(image, board).offsets).toEqual([slot.offset]);
    board.metadata.minorVersion = 4;
    expect(imageCompatibility(image, board).offsets).toEqual([]);
    board.metadata.minorVersion = 2;
    expect(imageCompatibility(image, board).offsets).toEqual([]);
    expect(imageCompatibility(await app(bytes => bytes.set([0xff, 0xff], 17)), board).offsets).toEqual([slot.offset]);
    board.metadata.minorVersion = undefined;
    expect(imageCompatibility(image, board).offsets).toEqual([]);
    const classic = await app(bytes => bytes.set([0, 0, 2], 12));
    expect(imageCompatibility(classic, snapshot([slot], 0)).offsets).toEqual([]);
  });

  it('requires verified application bytes without a trailing payload', async () => {
    const invalid = await app(bytes => { bytes[303] ^= 1; });
    const generic = await app(bytes => { bytes[32] = 0; bytes[303] ^= 0x32; });
    const trailing = await app();
    trailing.bytes = new Uint8Array([...trailing.bytes, 0xff]);
    const unchecked = await app();
    unchecked.binary.integrity = 'unchecked';
    for (const image of [invalid, generic, trailing, unchecked]) {
      expect(imageCompatibility(image, snapshot()).offsets).toEqual([]);
    }
  });

  it('requires explicitly disabled flash encryption and secure boot', async () => {
    const image = await app();
    for (const label of ['Flash Encryption', 'Secure Boot']) {
      const board = snapshot();
      board.esp.securityFacts.find(f => f.label === label)!.value = 'ENABLED';
      expect(imageCompatibility(image, board).offsets).toEqual([]);
      board.esp.securityFacts = board.esp.securityFacts.filter(f => f.label !== label);
      expect(imageCompatibility(image, board).offsets).toEqual([]);
    }
  });
});

it('checks exact app bytes in every fitting slot and distinguishes a version match', async () => {
  const image = await app(bytes => { bytes[48] = 65; bytes[303] ^= 65; });
  const board = snapshot([slot, { ...slot, offset: 0x30000 }, { ...slot, offset: 0x50000, encrypted: true }]);
  const reader = board.reader!;
  reader.readApplications = async () => ({ apps: [slot, { ...slot, offset: 0x30000 }].map(s => ({
    offset: s.offset, version: 'A',
  })) as Awaited<ReturnType<typeof reader.readApplications>>['apps'],
  ota: { status: 'selected', offset: slot.offset, sequence: 3, slotLabel: 'factory' } });
  let calls = 0;
  reader.readFlash = async request => {
    if (request.mode !== 'regions' || !request.fromTable) throw Error();
    expect(request.ranges[0].length).toBe(image.bytes.length);
    const copy = image.bytes.slice();
    if (++calls === 1) copy[38]++;
    return [copy];
  };
  const rows = await compareFirmware(image, board, new AbortController().signal, () => {});
  expect(rows.map(row => row.match)).toEqual(['versionOnly','identical',undefined]);
  expect(rows[0].selected).toBe(true);
  expect(calls).toBe(2);
  reader.readFlash = async () => [new Uint8Array(1)];
  await expect(compareFirmware(image, board, new AbortController().signal, () => {})).rejects.toThrow('Incomplete');
  await expect(compareFirmware(image, board, AbortSignal.abort(), () => {})).rejects.toThrow();
});
