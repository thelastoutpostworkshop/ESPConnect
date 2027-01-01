import { describe, expect, it, vi } from 'vitest';
import { compareBoard, compareImages, compareInstalled, compareKeys, compareLayouts, comparisonReport } from '../utils/backupDiff';
import { inspectEspBinary } from '../utils/espBinary';
import type { LocalImage, OfflineImage } from '../services/deviceBackend';

const signal = new AbortController().signal;
const app = { label: 'app0', type: 0, subtype: 16, offset: 16, size: 8 };
const nvs = { label: 'cfg', type: 1, subtype: 2, offset: 32, size: 8 };
const key = (key: string, value: unknown) => ({ namespace: 'wifi', key, type: 'string', value });

function backup(version: string): OfflineImage {
  const bytes = new Uint8Array(48);
  return {
    kind: 'backup', name: 'firmware.bin', bytes, flashBytes: bytes.length,
    boot: { offset: 0, entry: 0, segments: 1, target: 'ESP32-C3' },
    table: { status: 'ok', entries: [app, nvs], checksum: 'valid', tableOffset: 8 },
    readNvsKeys: () => [key('pwd', 'secret' + version)],
    reader: {
      readApplications: vi.fn(async () => ({ apps: [{ offset: app.offset, version }] })),
    } as unknown as OfflineImage['reader'],
  };
}

async function executable(byte: number): Promise<LocalImage> {
  const bytes = new Uint8Array(48);
  bytes.set([0xe9, 1]);
  bytes[28] = 4;
  bytes[32] = byte;
  bytes[47] = 0xef ^ byte;
  return { kind: 'executable', bytes, name: 'app.bin', flashBytes: bytes.length, binary: (await inspectEspBinary(bytes))! };
}

describe('local image comparison', () => {
  it('recognizes moved labels and changes to size and flags, including repeated labels', () => {
    const rows = compareLayouts([app, nvs], [
      { ...nvs, offset: app.offset, encrypted: true }, { ...app, offset: nvs.offset, size: 16 },
    ]);
    expect(rows.map(r => r.name)).toEqual(['app0', 'cfg']);
    expect(rows[0].fields?.map(field => field.label)).toEqual(['partitions.table.offset', 'partitions.table.size']);
    expect(rows[1].fields?.map(field => field.label)).toEqual(['partitions.table.offset', 'compareUx.flags']);
    const duplicate = { ...nvs, offset: 56 };
    expect(compareLayouts([nvs, duplicate], [duplicate, nvs]).map(r => r.change)).toEqual(['unchanged', 'unchanged']);
  });

  it('compares complete NVS values without returning them', () => {
    const blob = (last: number) => ({ ...key('blob', Uint8Array.of(1, 2, last)), type: 'blob' });
    const changes = compareKeys(
      [key('old', 'secret'), key('pwd', 'secret'), blob(3)],
      [key('pwd', 'secret!'), key('new', 'secret'), blob(4)],
    );
    expect(changes).toEqual([
      { path: 'wifi / blob', change: 'modified' }, { path: 'wifi / new', change: 'added' },
      { path: 'wifi / old', change: 'removed' }, { path: 'wifi / pwd', change: 'modified' },
    ]);
    expect(compareKeys([blob(8)], [blob(8)])).toEqual([]);
  });

  it('compares segment contents even if sizes and addresses agree', async () => {
    const result = await compareImages(await executable(1), await executable(2), signal);
    expect(result.rows).toMatchObject([{ offset: 32, change: 'modified' }]);
    expect(result.fields[0]).toMatchObject({ before: '48 B', after: '48 B' });
  });

  it('reports changed bytes outside partitions separately from app and NVS changes', async () => {
    const first = backup('1');
    const next = backup('2');
    for (const index of [0, 16, 24, 32, 47]) next.bytes[index] = 1;
    const result = await compareImages(first, next, signal);
    expect(result.outside).toBe(3);
    expect(result.rows[0].fields).toContainEqual({ label: 'apps.details.version', before: '1', after: '2' });
    expect(result.rows[1].keys).toEqual([{ path: 'wifi / pwd', change: 'modified' }]);
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('compares a device layout entirely from supplied metadata', () => {
    const image = backup('1');
    const result = compareBoard(image, { entries: [app], target: 'ESP32-C6', flashBytes: 64 });
    expect(result.rows.map(row => row.change)).toEqual(['unchanged', 'removed']);
    expect(result.fields[0]).toMatchObject({ before: 'ESP32-C3', after: 'ESP32-C6' });
    expect(image.reader.readApplications).not.toHaveBeenCalled();
  });

  it('omits user-controlled names, paths and descriptors from the exported report', async () => {
    const first = backup('private version');
    const next = backup('2');
    next.bytes.fill(8);
    const result = await compareImages(first, next, signal);
    result.rows[0].files = [{ path: '/private.txt', change: 'added' }];
    const report = comparisonReport(result);
    expect(report.rows[1].keys).toEqual({ added: 0, removed: 0, modified: 1 });
    expect(JSON.stringify(report)).not.toMatch(/private|secret|app0|cfg|wifi|pwd/);
  });

  it('reads only matching complete unencrypted regions after explicit selection', async () => {
    const image = backup('1');
    const readFlash = vi.fn(async () => [new Uint8Array(8).fill(23)]);
    const board = { entries: [app, nvs], readFlash, flashReadLimit: 32 };
    compareBoard(image, board);
    expect(readFlash).not.toHaveBeenCalled();
    const result = await compareInstalled(image, board, signal, vi.fn());
    expect(readFlash).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'regions', fromTable: true, ranges: [{ offset: app.offset, length: app.size }],
    }));
    expect(result.readBytes).toBe(8);
    expect(result.rows.map(row => row.contents)).toEqual(['different', 'skipped']);
    const encrypted = { ...app, encrypted: true };
    image.table.entries = [encrypted];
    await expect(compareInstalled(image, { ...board, entries: [encrypted] }, signal, vi.fn())).rejects.toThrow('noMatches');
    expect(readFlash).toHaveBeenCalledTimes(1);
  });

  it('rejects mixed types, partial backups and cancelled requests', async () => {
    const first = backup('1');
    await expect(compareImages(first, await executable(1), signal)).rejects.toThrow('unsupported');
    await expect(compareImages(first, { ...first, bytes: new Uint8Array(37) }, signal)).rejects.toThrow('incomplete');
    await expect(compareImages(first, first, AbortSignal.abort())).rejects.toThrow();
  });
});
