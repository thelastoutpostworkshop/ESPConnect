import { deflateRawSync, gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { crc32, storeZip } from '../utils/partitionArchive';
import { inflateResource, scanResources } from '../utils/imageResources';

const signal = new AbortController().signal;
const scan = (bytes: Uint8Array) => scanResources(bytes, signal);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
// The APP segment deliberately contains a false end marker.
const jpeg = Buffer.from('ffd8ffe00006ffd90000ffc0000b080001000101011100ffda0008010100003f0034ff0001ffd9', 'hex');

it('finds byte-exact unaligned raster resources inside a view, skips markers in metadata and checks PNG CRCs', async () => {
  const input = Buffer.concat([Buffer.of(0, 1, 2, 3), png, gif, jpeg, Buffer.of(255, 254, 1)]).subarray(1);
  const before = Buffer.from(input);
  const { items } = await scan(input);
  expect(items.map(r => [r.kind, r.detail, r.confidence])).toEqual([
    ['png', '1 × 1', 'verified'], ['gif', '1 × 1', 'verified'], ['jpeg', '1 × 1', 'verified'],
  ]);
  expect(items.map(r => input.subarray(r.offset, r.offset + r.length))).toEqual([png, gif, jpeg]);
  expect(input).toEqual(before);
  input[15] ^= 1;
  expect((await scan(input)).items[0]).toMatchObject({ kind: 'png', length: 0, confidence: 'possible' });
});

it('recognizes bounded UTF-8 data, preserving exact original bytes without running scripts or collecting names', async () => {
  const examples = {
    html: '<!DOCTYPE html><html><script>throw Error("private")</script></html>',
    css: '.screen { color: #abc; }',
    js: 'const privateLabel = () => { throw Error("private"); };',
    svg: '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><path /></svg>',
    json: JSON.stringify({ name: 'été', quoted: '"}]', arr: [1, 2] }),
  };
  const input = Buffer.from('\x00' + Object.values(examples).join('\x00') + '\x00');
  const { items } = await scan(input);
  expect(items.map(r => r.kind)).toEqual(Object.keys(examples));
  expect(items.map(r => input.subarray(r.offset, r.offset + r.length).toString())).toEqual(Object.values(examples));
  expect(items.map(r => r.confidence)).toEqual(['probable', 'probable', 'probable', 'probable', 'verified']);
  expect(JSON.stringify(items)).not.toContain('private');
  const bad = Buffer.from('hello{wat}\x00foo();\x00{"unclosed": 1\x00<svg\x00<html>\x00');
  expect((await scan(bad)).items).toEqual([]);
});

it('reports only the framed public certificate without adjacent private material', async () => {
  const der = Buffer.from('3009300101300102030100', 'hex');
  const certificate = '-----BEGIN CERTIFICATE-----\n' + der.toString('base64') + '\n-----END CERTIFICATE-----';
  const input = Buffer.from('prefix' + certificate + '\n-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----');
  expect((await scan(input)).items).toEqual([{ kind: 'certificate', confidence: 'probable', offset: 6, length: certificate.length }]);
  expect((await scan(Buffer.from(certificate.replace(der.toString('base64'), 'AAAA')))).items).toEqual([]);
});

it('finds complete gzip members using stored, fixed and dynamic blocks, optional names and consecutive streams', async () => {
  const text = Buffer.from('<html>' + 'embedded markup and literals '.repeat(5000) + '</html>');
  const stored = gzipSync(text, { level: 0 });
  const fixed = gzipSync(Buffer.from('<html>small</html>'));
  const dynamic = gzipSync(text);
  const named = Buffer.concat([fixed.subarray(0, 10), Buffer.from('private.html\0'), fixed.subarray(10)]);
  named[3] |= 8;
  const input = Buffer.concat([Buffer.of(0, 1, 2), stored, fixed, dynamic, named, Buffer.of(1, 2, 3)]);
  const result = await scan(input);
  expect(result.items).toHaveLength(4);
  expect(result.items.map(r => input.subarray(r.offset, r.offset + r.length))).toEqual([stored, fixed, dynamic, named]);
  expect(result.items.every(r => r.confidence === 'verified' && r.detail === 'HTML')).toBe(true);
  expect(JSON.stringify(result)).not.toContain('private');
  expect(Buffer.from(await inflateResource(dynamic, signal))).toEqual(text);
});

it('keeps corrupt, truncated and oversized compressed payloads out of verified results', async () => {
  const bad = gzipSync(Buffer.from('bad trailer'));
  bad[bad.length - 8] ^= 1;
  const large = gzipSync(Buffer.alloc(4 * 1024 * 1024 + 1));
  const bytes = Buffer.concat([bad, large, bad.subarray(0, 7)]);
  const { items, limited } = await scan(bytes);
  expect(items).toHaveLength(3);
  expect(items.every(r => !r.length && r.confidence === 'possible')).toBe(true);
  expect(limited).toBe(true);
  await expect(inflateResource(bad, signal)).rejects.toThrow();
  await expect(inflateResource(large, signal)).rejects.toThrow();
});

it.each([false, true])('verifies embedded ZIP contents and central records, deflate=%s', async deflate => {
  const zip = storeZip([{ name: 'private.jpg', bytes: deflate ? deflateRawSync(jpeg) : jpeg, crc: crc32(jpeg) }]);
  if (deflate) {
    const view = new DataView(zip.buffer);
    const central = view.getUint32(zip.length - 6, true);
    for (const at of [4, central + 6]) {
      view.setUint16(at + 4, 8, true);
      view.setUint32(at + 18, jpeg.length, true);
    }
  }
  const image = Buffer.concat([Buffer.of(7, 6, 5), zip, Buffer.of(4, 3)]);
  expect((await scan(image)).items).toMatchObject([{ kind: 'zip', length: zip.length, offset: 3, confidence: 'verified' }]);
  image[43] ^= 1;
  expect((await scan(image)).items[0]).toMatchObject({ kind: 'zip', length: 0, confidence: 'possible' });
});

it('keeps resource starts on scanner chunk boundaries and caps output', async () => {
  const prefix = Buffer.alloc(256 * 1024 - 2);
  const input = Buffer.concat([prefix, Buffer.from('<html>ok</html>\0'), png]);
  const progress: number[] = [];
  const result = await scanResources(input, signal, n => progress.push(n));
  expect(result.items.map(r => r.kind)).toEqual(['html', 'png']);
  expect(progress.at(-1)).toBe(1);
  const many = await scan(Buffer.concat(Array(200).fill(gif)));
  expect(many.limited).toBe(true);
  expect(many.items.length).toBeLessThanOrEqual(128);
});

it('rejects array subscripts and unfinished stylesheet text, while recognizing valid JSON arrays', async () => {
  const input = Buffer.from('records[1234];\x00[false, true, null, -2]\x00header {' + 'x'.repeat(128 * 1024));
  expect((await scan(input)).items).toEqual([{ kind: 'json', confidence: 'verified', offset: 15, length: 23 }]);
});

it('bounds total archive work even across many short members', async () => {
  const packed = gzipSync(Buffer.alloc(4 * 1024 * 1024));
  const result = await scan(Buffer.concat(Array(5).fill(packed)));
  expect(result.limited).toBe(true);
  expect(result.items.map(r => r.confidence)).toEqual(['verified', 'verified', 'verified', 'verified', 'possible']);
});

it('stops promptly when cancelled', async () => {
  const controller = new AbortController();
  await expect(scanResources(Buffer.alloc(1024 * 1024), controller.signal, () => controller.abort()))
    .rejects.toMatchObject({ name: 'AbortError' });
  await expect(inflateResource(gzipSync(png), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
});
