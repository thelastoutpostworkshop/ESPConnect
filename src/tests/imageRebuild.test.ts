import { describe, expect, it, vi } from 'vitest';
import type { FilesystemRequest, InspectionReader, OfflineImage } from '../services/deviceBackend';
import { prepareReplacement, rebuildImage, reviewDrafts } from '../utils/imageRebuild';

function setup() {
  const bytes = new Uint8Array(0x20000).fill(0x42);
  const image: OfflineImage = {
    kind: 'backup', name: 'board.BIN', bytes, flashBytes: bytes.length,
    table: { status: 'ok', tableOffset: 0x8000, checksum: 'valid', entries: [
      { label: 'nvs', type: 1, subtype: 2, offset: 0x9000, size: 0x2000 },
      { label: 'data', type: 1, subtype: 0x82, offset: 0x10000, size: 0x2000, detectedFilesystem: 'littlefs' },
      { label: 'fat', type: 1, subtype: 0x81, offset: 0x14000, size: 0x2000, detectedFilesystem: 'fatfs', fatBits: 12 },
    ] },
    reader: { close: vi.fn() } as unknown as InspectionReader,
  };
  const drafts = image.table.entries.slice(1).map(({ offset, size }, i) => {
    const data = bytes.slice(offset, offset + size);
    data[0] = i;
    data[1] = i + 1;
    if (!i) data[size - 1] = 0x55;
    return { offset, bytes: data };
  });
  const read = vi.fn(async (_request: FilesystemRequest) => ({ status: 'ok' }));
  const close = vi.fn();
  const reopen = vi.fn(async (file: File): Promise<OfflineImage> => ({
    ...image, table: structuredClone(image.table), bytes: new Uint8Array(await file.arrayBuffer()),
    reader: { readFilesystem: read, close } as unknown as InspectionReader,
  }));
  return { image, drafts, reopen, read, close };
}

describe('offline image rebuild', () => {
  it('counts sectors once and applies only the selected draft to an independent copy', async () => {
    const { image, drafts, reopen, read, close } = setup();
    expect(reviewDrafts(image, drafts).rows.map(r => r.changedSectors)).toEqual([2, 1]);
    const expected = image.bytes.slice();
    expected.set(drafts[1].bytes, drafts[1].offset);
    const { name, bytes } = await rebuildImage(image, [drafts[1]], reopen);
    expect(name).toBe('board-edited.bin');
    expect(bytes.every((b, i) => b === expected[i])).toBe(true);
    expect(read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ offset: 0x14000, expectedFormat: 'fatfs' }));
    expect(close).toHaveBeenCalledOnce();
    expect(image.reader.close).not.toHaveBeenCalled();
    bytes.fill(0);
    expect(image.bytes.every(b => b === 0x42)).toBe(true);
    expect(drafts[1].bytes[0]).toBe(1);
  });

  it('reopens and reads all selected filesystems regardless of selection order', async () => {
    const { image, drafts, reopen, read } = setup();
    await rebuildImage(image, drafts.reverse(), reopen);
    expect(read.mock.calls.map(([request]) => request.expectedFormat)).toEqual(['fatfs', 'littlefs']);
  });

  it('blocks partial images even when only an unselected partition would be truncated', async () => {
    const { image, drafts, reopen } = setup();
    await expect(rebuildImage({ ...image, partial: true }, drafts, reopen)).rejects.toThrow();
    for (const offset of [0x8100, 0x11000, 0x1f000, NaN]) {
      image.table.entries[2].offset = offset;
      await expect(rebuildImage(image, [drafts[0]], reopen)).rejects.toThrow();
    }
    expect(reopen).not.toHaveBeenCalled();
  });

  it('refuses duplicate, missing, unchanged, out-of-bounds or non-filesystem drafts', async () => {
    const { image, drafts: [draft], reopen } = setup();
    for (const selection of [[], [draft, draft], [{ ...draft, offset: draft.offset + 1 }],
      [{ ...draft, bytes: draft.bytes.slice(1) }], [{ ...draft, offset: 0x9000 }],
      [{ ...draft, bytes: draft.bytes.slice().fill(0x42) }]]) {
      await expect(rebuildImage(image, selection, reopen)).rejects.toThrow();
    }
    expect(reopen).not.toHaveBeenCalled();
  });

  it('rejects encrypted, read-only or unrecognized slots', async () => {
    for (const change of [{ encrypted: true }, { readOnly: true }, { detectedFilesystem: 'unknown' }, { type: 0 }]) {
      const { image, drafts, reopen } = setup();
      Object.assign(image.table.entries[1], change);
      await expect(rebuildImage(image, drafts, reopen)).rejects.toThrow();
      expect(reopen).not.toHaveBeenCalled();
    }
  });

  it('checks all bytes including boot code, unselected data, gaps, selected bytes and the tail', async () => {
    const { image, drafts, reopen, close } = setup();
    for (const offset of [0, 0x8000, 0x9000, 0x10000, 0x13000, 0x14000, 0x1ffff]) {
      await expect(rebuildImage(image, [drafts[0]], async file => {
        const result = await reopen(file);
        result.bytes[offset] ^= 1;
        return result;
      })).rejects.toThrow();
    }
    expect(close).toHaveBeenCalledTimes(7);
  });

  it('rejects altered layouts, changed formats and unreadable filesystems', async () => {
    const { image, drafts, reopen, read, close } = setup();
    for (const patch of [{ label: 'other' }, { detectedFilesystem: 'spiffs' }, { fatBits: 16 }]) {
      await expect(rebuildImage(image, [drafts[1]], async file => {
        const result = await reopen(file);
        Object.assign(result.table.entries[2], patch);
        return result;
      })).rejects.toThrow();
    }
    read.mockResolvedValueOnce({ status: 'corrupt' });
    await expect(rebuildImage(image, drafts, reopen)).rejects.toThrow();
    expect(close).toHaveBeenCalledTimes(4);
  });
});

it('rejects malformed app drafts, mismatched targets, protected slots and truncated volumes', async () => {
  const { image, drafts, reopen } = setup();
  const p = image.table.entries[1];
  await expect(prepareReplacement(image, p.offset, new File(['short'],'fs.bin'))).rejects.toThrow();
  Object.assign(p,{ type: 0, subtype: 0 });
  await expect(rebuildImage(image,[{...drafts[0],application:true}],reopen)).rejects.toThrow('Target mismatch');
  const bytes = new Uint8Array(304);
  bytes.set([0xe9,1,2,0,0,0,0,0,0,0,0,0,5]);
  bytes.set([0,1,0,0,0x32,0x54,0xcd,0xab],28);
  bytes[303] = bytes.subarray(32,288).reduce((v,b)=>v^b,0xef);
  const file = new File([bytes],'app.bin');
  const full = { ...image, flashBytes: 1048576, bytes: new Uint8Array(1048576),
    boot: {offset:0,entry:0,target:'ESP32-S3',segments:1} };
  await expect(prepareReplacement(full,p.offset,file)).rejects.toThrow('Target mismatch');
  p.readOnly = true;
  await expect(prepareReplacement(full,p.offset,file)).rejects.toThrow('Invalid slot');
});
