import { describe, expect, it, vi } from 'vitest';
import { adjacentByte, compareText, fileText, hexCell, imageDifferences, type ImagePair } from '../utils/imageDiff';
import type { OfflineImage } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';

const signal = new AbortController().signal;
const encode = (text: string) => new TextEncoder().encode(text);
const files = {
  type: 1, subtype: 0x82, offset: 4096, size: 8192, label: 'files', detectedFilesystem: 'littlefs' as const,
};

function backup(length: number, entries: PartitionTableEntry[] = []): OfflineImage {
  return {
    kind: 'backup', bytes: new Uint8Array(length).fill(255), name: 'device.bin', flashBytes: length,
    table: { status: 'ok', checksum: 'valid', entries, tableOffset: 0 },
    reader: {} as OfflineImage['reader'],
  };
}

describe('advanced local comparison', () => {
  it('aligns by absolute offset, includes short tails and navigates changes across empty blocks', async () => {
    const a = backup(4096 * 4);
    const b = backup(a.bytes.length + 1);
    b.bytes.fill(0, 4095, 4097);
    b.bytes[4103] = 9;
    const pair: ImagePair = [a, b];
    const diff = await imageDifferences(pair, signal);
    expect(diff.count).toBe(4);
    expect(diff.changed).toBe(3);
    expect(diff.bins.map(s => s.changed)).toEqual([1, 1, 0, 0, 1]);
    expect(hexCell(pair, diff, 4095)).toEqual({ offset: 4095, changed: true, before: 'FF', after: '00' });
    expect(hexCell(pair, diff, a.bytes.length)).toMatchObject({ before: '––', after: 'FF', changed: true });
    const offsets = [4095, 4096, 4103, a.bytes.length];
    offsets.forEach((at, i) => {
      expect(adjacentByte(pair, diff, at, 1)).toBe(offsets[i + 1]);
      expect(adjacentByte(pair, diff, at, -1)).toBe(offsets[i - 1]);
    });
  });

  it('counts only occupied sectors and measures validated firmware without its padding', async () => {
    const app = { type: 0, subtype: 0, label: 'factory', offset: 0, size: 4096 };
    const a = backup(16384, [app, files]);
    const b = backup(16384, [app, files]);
    b.bytes.fill(0, 0, 48);
    b.bytes.set([0xe9, 1]);
    b.bytes[28] = 4;
    b.bytes[47] = 0xef;
    b.bytes[files.offset + 4101] = 0;
    const diff = await imageDifferences([a, b], signal);
    expect(diff.rows[0].after).toMatchObject({ firmware: 48, used: 1, total: 1 });
    expect(diff.rows[1].before).toMatchObject({ used: 0, total: 2 });
    expect(diff.rows[1].after).toMatchObject({ used: 1, total: 2 });
    b.bytes[47] = 0;
    expect((await imageDifferences([a, b], signal)).rows[0].after?.firmware).toBeUndefined();
  });

  it('hides NVS, key and encrypted bytes in both columns if either layout marks them', async () => {
    const a = backup(16384, [{ ...files, subtype: 2, size: 4096 }, { ...files, offset: 8192, subtype: 4, size: 4096 }]);
    const b = backup(16384, [{ ...files, encrypted: true, offset: 12288, size: 4096 }]);
    b.bytes.fill(32);
    const pair: ImagePair = [a, b];
    const diff = await imageDifferences(pair, signal);
    expect(hexCell(pair, diff, 4095)).toMatchObject({ before: 'FF', after: '20' });
    for (const at of [4096, 8192, 12288]) {
      expect(hexCell(pair, diff, at)).toMatchObject({ before: '••', after: '••' });
    }
    expect(diff.rows).toHaveLength(0);
  });

  it('bounds map size and aborts a large scan before returning stale data', async () => {
    const pair: ImagePair = [backup(1048577), backup(1048577)];
    const diff = await imageDifferences(pair, signal);
    expect(diff.bins.length).toBeLessThanOrEqual(64);
    expect(diff.count).toBe(0);
    expect(diff.bins.at(-1)?.end).toBe(1048577);
    const abort = new AbortController();
    const pending = imageDifferences(pair, abort.signal);
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('aligns inserted, removed and modified lines without losing Unicode or final newlines', () => {
    const a = encode('old\nfirst\nremoved\nanchor\nend');
    const b = encode('café\nfirst\nanchor\nnew\nend\n');
    const rows = compareText(a, b);
    expect(rows[0]).toMatchObject({ before: 'old', after: 'café', changed: true });
    expect(rows[2]).toMatchObject({ before: 'removed', right: undefined, changed: true });
    expect(rows[3]).toMatchObject({ left: 4, right: 3, changed: false });
    expect(rows[4]).toMatchObject({ left: undefined, after: 'new', changed: true });
    expect(rows.at(-1)).toMatchObject({ left: undefined, after: '', changed: true });
  });

  it('rejects invalid UTF-8, controls and excessive text before line alignment', () => {
    for (const bytes of [Uint8Array.of(255), encode('bad\x00'), encode('\u202E'), encode('\n'.repeat(2048)),
      encode('a'.repeat(128 * 1024 + 1))]) {
      expect(() => compareText(bytes, encode('ok'))).toThrow();
    }
  });

  it('requests only local filesystem data and refuses protected areas and cancelled loads', async () => {
    const a = backup(16384, [files]);
    const b = backup(16384, [files]);
    const read = (value: string) => vi.fn(async () => ({
      status: 'ok', cachedFiles: new Map([['/prefs', encode(value)]]),
    })) as unknown as OfflineImage['reader']['readFilesystem'];
    a.reader.readFilesystem = read('old');
    b.reader.readFilesystem = read('new');
    await expect(fileText([a, b], files.offset, '/prefs', signal)).resolves.toMatchObject([{ before: 'old', after: 'new' }]);
    await expect(fileText([a, b], files.offset, '/prefs', AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    a.table.entries = [{ ...files, encrypted: true }];
    await expect(fileText([a, b], files.offset, '/prefs', signal)).rejects.toThrow('unsupported');
    expect(a.reader.readFilesystem).toHaveBeenCalledTimes(1);
    expect(b.reader.readFilesystem).toHaveBeenCalledTimes(1);
  });
});
