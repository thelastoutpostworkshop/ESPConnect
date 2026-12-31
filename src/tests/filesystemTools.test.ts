import { describe, expect, it } from 'vitest';
import { decodeText, encodeText, folderArchive, formatJson, maxTextSize, selectedEntries, textFile } from '../utils/filesystemTools';
import { storeZip } from '../utils/partitionArchive';
import type { LittlefsEntry } from '../types/littlefs';

describe('folder and selection ZIP', () => {
  const bytes = Uint8Array.of(65);
  const files = new Map([['/web/é.txt', bytes], ['/web2/a', bytes]]);
  const entries: LittlefsEntry[] = ['/web', '/web/empty', '/web/é.txt', '/web2', '/web2/a'].map(path => ({
    name: path.split('/').at(-1)!, type: files.has(path) ? 'file' : 'dir', size: files.get(path)?.length ?? 0, path,
  }));

  it('preserves empty folders, file bytes, UTF-8 and parent boundaries', () => {
    const zip = folderArchive(entries, files, '/web');
    const view = new DataView(zip.buffer);
    expect(view.getUint16(zip.length - 12, true)).toBe(2);
    const second = 30 + 'empty/'.length;
    expect(view.getUint16(second + 6, true)).toBe(0x800);
    expect(view.getUint32(second + 14, true)).toBe(0xd3d99e8b);
    expect(new TextDecoder().decode(zip.slice(second + 30, second + 37))).toBe('é.txtA');
    const selected = folderArchive(entries, files, '/', ['/web']);
    expect(new TextDecoder().decode(selected)).toContain('web/empty/');
    expect(new TextDecoder().decode(selected)).not.toContain('web2');
    expect(() => selectedEntries(entries, '/web', ['/web2/a'])).toThrow();
    expect(() => folderArchive(entries, new Map(), '/')).toThrow();
  });

  it.each(['/etc', '../x', '..\\x', 'a//b', 'a/./b', 'c:/x', 'nul.txt', 'LPT1', 'bad.', 'a:b', 'a\x00b', 'a\\b'])(
    'rejects unsafe paths like %s', name => expect(() => storeZip([{ name, bytes }])).toThrow(),
  );
  it('rejects collisions and files used as folders', () => {
    expect(() => storeZip([{ name: 'é', bytes }, { name: 'e\u0301', bytes }])).toThrow();
    expect(() => storeZip([{ name: 'a', bytes }, { name: 'A/file', bytes }])).toThrow();
  });
});

describe('editing text locally', () => {
  it('retains the original UTF-8 BOM and CRLF line endings', () => {
    const original = new TextEncoder().encode('\ufeffhello\r\n');
    expect(encodeText('héllo\n', original)).toEqual(new TextEncoder().encode('\ufeffhéllo\r\n'));
    expect(decodeText(Uint8Array.of(0xff))).toBeUndefined();
    expect(decodeText(Uint8Array.of(0))).toBeUndefined();
    expect(decodeText(new Uint8Array(maxTextSize + 1))).toBeUndefined();
    expect(['index.HTML', 'style.css', 'config.ini', 'main.cfg', '.env', 'wifi.json'].every(textFile)).toBe(true);
  });

  it('formats JSON without rounding device IDs, rewriting escapes or dropping duplicate keys', () => {
    const value = '{"id":9007199254740993,"id":["a } : , \\" b",{},[]]}\n';
    expect(formatJson(value)).toBe('{\n  "id": 9007199254740993,\n  "id": [\n    "a } : , \\" b",\n    {},\n    []\n  ]\n}\n');
    expect(() => formatJson('{')).toThrow();
    expect(() => formatJson('['.repeat(900) + ']'.repeat(900))).toThrow(RangeError);
  });
});
