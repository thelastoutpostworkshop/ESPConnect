import { expect, it } from 'vitest';
import { blockOverview, findBytes, hexRange, imageRegions, searchBytes, stringPage } from '../utils/imageHex';

const signal = new AbortController().signal;
const encoder = new TextEncoder();

it('bounds extraction to available bytes and clips only the displayed regions', () => {
  expect(hexRange('0x10', '0x10', 32)).toEqual({ offset: 16, length: 16 });
  expect(hexRange('31', '1', 32)).toEqual({ offset: 31, length: 1 });
  for (const [start, size] of [['', '16'], ['32', '1'], ['0', '0'], ['-1', '2'], ['1.1', '3'], ['2', '31']]) {
    expect(hexRange(start, size, 32)).toBeUndefined();
  }
  expect(imageRegions([
    { offset: 16, size: 32, label: 'partial' },
    { offset: 32, size: 20, label: 'missing' },
    { offset: -1, size: 1, label: 'invalid' },
  ], 32)).toEqual([{ offset: 16, size: 16, label: 'partial' }]);
});

it('accepts exact byte sequences and UTF-8 without trimming text', () => {
  expect(searchBytes('0xAA, 0x01 bBcc', 'hex')).toEqual(Uint8Array.of(170, 1, 187, 204));
  expect(searchBytes(' ß ', 'text')).toEqual(encoder.encode(' ß '));
  for (const input of ['', ' ', '1 2', '001', 'xy', 'abbbcdx', '11'.repeat(257)]) {
    expect(searchBytes(input, 'hex')).toBeUndefined();
  }
});

it('finds overlapping and wrapped matches, never joining the file ends', async () => {
  const bytes = encoder.encode('abaababa');
  const find = (s: string, from: number) => findBytes(bytes, encoder.encode(s), from, signal);
  expect(await find('aba', 0)).toBe(0);
  expect(await find('aba', 1)).toBe(3);
  expect(await find('aba', 4)).toBe(5);
  expect(await find('aba', 6)).toBe(0);
  expect(await find('baba', 7)).toBe(4);
  expect(await find('aab', 7)).toBe(2);
  expect(await find('aabaaba', 0)).toBe(-1);
  expect(await find('xx', 0)).toBe(-1);
});

it('crosses scan boundaries and supports cancellation on repetitive inputs', async () => {
  const bytes = new Uint8Array(1024 * 1024).fill(255);
  bytes[512 * 1024] = 24;
  const needle = new Uint8Array(260).fill(255);
  needle[needle.length - 1] = 24;
  expect(await findBytes(bytes, needle, 0, signal)).toBe(512 * 1024 - 259);
  const abort = new AbortController();
  const pending = stringPage(bytes, 0, abort.signal);
  abort.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});

it('distinguishes all-FF blocks and counts the final partial block once', async () => {
  const bytes = new Uint8Array(4096 * 128 + 10).fill(255);
  bytes[4095] = bytes[bytes.length - 1] = 0;
  const { bins, total, occupied } = await blockOverview(bytes, signal);
  expect(bins.length).toBeLessThanOrEqual(64);
  expect(total).toBe(129);
  expect(occupied).toBe(2);
  expect(bins.at(-1)?.end).toBe(bytes.length);
  expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(total);
});

it('paginates strings, truncates only previews and includes runs at EOF', async () => {
  const bytes = encoder.encode('abcd\0' + 'Hello\0'.repeat(32) + 'A'.repeat(200000));
  const page = await stringPage(bytes, 0, signal);
  expect(page.rows.length).toBe(32);
  expect(page.rows[0]).toEqual({ offset: 5, length: 5, preview: 'Hello' });
  expect(page.next).toBe(5 + 6 * 32);
  const last = await stringPage(bytes, page.next!, signal);
  expect(last.rows).toEqual([{ offset: page.next, length: 200000, preview: 'A'.repeat(120) }]);
  expect(last.next).toBeUndefined();
});
