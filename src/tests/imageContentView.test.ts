import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { contentBytes, contentName, openContent, previewData } from '../utils/imageContentView';
import type { ContentItem } from '../utils/imageContents';
import { storeZip } from '../utils/partitionArchive';

const item: ContentItem = { kind: 'html', offset: 2, length: 4, confidence: 'probable' };
const unavailable = async (): Promise<never> => { throw Error('Unexpected parser'); };
const signal = new AbortController().signal;

it('extracts only the identified range and refuses uncertain boundaries', () => {
  const bytes = Buffer.from('--demo--');
  expect(contentBytes(item, bytes)).toEqual(Buffer.from('demo'));
  expect(contentName(item)).toBe('html-0x2.html.txt');
  expect(() => contentBytes({ ...item, length: 0 }, bytes)).toThrow();
  expect(() => contentBytes({ ...item, confidence: 'possible' }, bytes)).toThrow();
  expect(() => contentBytes({ ...item, offset: 5 }, bytes)).toThrow();
});

it('previews text as source, limits long previews, and refuses oversize raster dimensions', () => {
  expect(previewData(Buffer.from('<svg onload="demo()"></svg>')).type).toBe('text');
  expect(previewData(Buffer.alloc(140000, 65))).toMatchObject({ type: 'text', clipped: true });
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
  gif.fill(255, 6, 10);
  expect(() => previewData(gif)).toThrow('Image bounds');
  expect(previewData(Buffer.of(0, 255))).toMatchObject({ type: 'binary' });
});

it('lists ZIP paths without writing members and previews gzip without replacing its data', async () => {
  const zip = storeZip([{ name: 'data.txt', bytes: Buffer.from('hello') }]);
  const packed = gzipSync('local data');
  const bytes = Buffer.concat([Buffer.alloc(2), zip, packed]);
  const view = await openContent({ ...item, kind: 'zip', confidence: 'verified', length: zip.length }, bytes, unavailable, signal);
  expect(view).toEqual({ type: 'list', entries: [{ name: 'data.txt', size: 5 }] });
  const source = { ...item, kind: 'gzip', offset: zip.length + 2, length: packed.length, confidence: 'verified' } as const;
  expect(await openContent(source, bytes, unavailable, signal)).toMatchObject({ type: 'text', text: 'local data' });
  expect(contentBytes(source, bytes)).toEqual(packed);
});
