import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { crc32, gzipSync } from 'node:zlib';

const volume = readFileSync('../ESPStub/client/tests/fixtures/littlefs/demo.bin');
const html = '<html><body><script>window.openedFromImage = 1</script></body></html>';
const compressed = gzipSync(Buffer.from(html));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

function makeApp(extra: Buffer) {
  const length = 256 + Math.ceil(extra.length / 4) * 4;
  const body = Buffer.alloc(32 + length);
  body.set([0xe9, 1, 2, 0x2f]);
  body.writeUInt16LE(9, 12);
  body.writeUInt32LE(0x3c000020, 24);
  body.writeUInt32LE(length, 28);
  body.writeUInt32LE(0xabcd5432, 32);
  extra.copy(body, 288);
  const footer = Buffer.alloc(16 - body.length % 16);
  footer[footer.length - 1] = body.subarray(32).reduce((a, b) => a ^ b, 0xef);
  return Buffer.concat([body, footer]);
}

async function scan(page: Page, buffer: Buffer) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  await page.getByTestId('open-image').click();
  await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
    name: 'demo.bin', mimeType: 'application/octet-stream', buffer,
  });
  await page.getByTestId('contents-scan').click();
  return page.getByTestId('content-row');
}

test('browses and extracts an unaligned LittleFS volume without replacing its parent application', async ({ page }) => {
  const rows = await scan(page, makeApp(Buffer.concat([Buffer.of(1, 2, 3), volume])));
  const disk = rows.filter({ hasText: 'LittleFS' });
  await expect(disk).toContainText('DROM · #0');
  await expect(disk.getByTestId('content-offset')).toHaveText('0x123');
  await disk.getByTestId('content-preview').click();
  const preview = page.getByTestId('contents-preview');
  await preview.getByRole('button', { name: 'Preview /hello.txt', exact: true }).click();
  await expect(preview.getByTestId('contents-source')).not.toBeEmpty();
  await preview.getByRole('button', { name: 'Back to files' }).click();
  await expect(preview.getByTestId('contents-files')).toContainText('/empty.txt');
  await preview.getByRole('button', { name: 'Close' }).click();
  const download = page.waitForEvent('download');
  await disk.getByTestId('content-extract').click();
  const file = await download;
  expect(readFileSync(await file.path()).equals(volume)).toBe(true);
  await disk.getByTestId('content-offset').click();
  await expect(page.getByTestId('hex-offset').locator('input')).toHaveValue('0x123');
});

test('shows compressed HTML as inert text and extracts the original compressed member', async ({ page }) => {
  const rows = await scan(page, makeApp(Buffer.concat([png, compressed])));
  const row = rows.filter({ hasText: 'GZIP' });
  await row.getByTestId('content-preview').click();
  const preview = page.getByTestId('contents-preview');
  await expect(preview.getByTestId('contents-source')).toHaveText(html);
  expect(await page.evaluate(() => 'openedFromImage' in window)).toBe(false);
  await expect(preview.locator('script')).toHaveCount(0);
  await preview.getByRole('button', { name: 'Close' }).click();
  const download = page.waitForEvent('download');
  await row.getByTestId('content-extract').click();
  expect(readFileSync(await (await download).path())).toEqual(compressed);
  await rows.filter({ hasText: 'PNG' }).getByTestId('content-preview').click();
  await expect(preview.locator('img')).toHaveJSProperty('naturalWidth', 1);
});

test('a failed open offers a local scan of the raw bytes at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 810 });
  const rows = await scan(page, Buffer.concat([Buffer.alloc(5), png, Buffer.of(255)]));
  await expect(rows.filter({ hasText: 'PNG' })).toContainText('0x5');
  const dialog = page.getByTestId('contents-dialog');
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByTestId('image-file')).toBeVisible();
});

test('identifies verified data, bounded markup and uncertain signatures separately', async ({ page }) => {
  const extra = Buffer.concat([Buffer.from('{"demo":123}\0' + html + '\0'), png.subarray(0, 16)]);
  const rows = await scan(page, makeApp(extra));
  await expect(rows.filter({ hasText: 'JSON' }).getByTestId('content-confidence')).toHaveText('Verified');
  const markup = rows.filter({ hasText: 'HTML' });
  await expect(markup.getByTestId('content-confidence')).toHaveText('Probable');
  const unknown = rows.filter({ hasText: 'PNG' });
  await expect(unknown.getByTestId('content-confidence')).toHaveText('Possible');
  await expect(unknown.getByTestId('content-preview')).toHaveCount(0);
  await expect(unknown.getByTestId('content-extract')).toHaveCount(0);
  await markup.getByTestId('content-preview').click();
  await expect(page.getByTestId('contents-source')).toHaveText(html);
  await page.getByTestId('contents-preview').getByRole('button', { name: 'Close' }).click();
  const download = page.waitForEvent('download');
  await markup.getByTestId('content-extract').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.html\.txt$/);
  expect(readFileSync(await file.path())).toEqual(Buffer.from(html));
});

test('cancels a scan without detaching the image, then starts a fresh scan', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/imageContents\.worker/, async route => {
    await held;
    await route.continue().catch(() => {});
  }, { times: 1 });
  await scan(page, makeApp(png));
  await page.getByTestId('contents-dialog').getByRole('button', { name: 'Cancel' }).click();
  release();
  await expect(page.getByTestId('contents-dialog')).toHaveCount(0);
  await page.getByTestId('contents-scan').click();
  await expect(page.getByTestId('content-row').filter({ hasText: 'PNG' })).toContainText('Verified');
  await page.getByTestId('contents-dialog').getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByTestId('segment-type')).toHaveText('DROM');
});

test('lists NVS keys while suppressing embedded JSON values in complete and truncated pages', async ({ page }) => {
  const data = Buffer.alloc(4096, 255);
  const secret = Buffer.from('{"private":"sample-value"}\0');
  const crc = (bytes: Buffer) => crc32(bytes, 0xffffffff);
  data.writeUInt32LE(0xfffffffe);
  data.writeUInt32LE(12, 4);
  data[8] = 0xfe;
  data.writeUInt32LE(crc(data.subarray(4, 28)), 28);
  data[32] = 0xea; // Three written slots
  const namespace = data.subarray(64, 96);
  const value = data.subarray(96, 128);
  namespace.set([0, 1, 1, 255]);
  namespace.write('demo\0', 8);
  namespace[24] = 1;
  value.set([1, 0x21, 2, 255]);
  value.write('settings\0', 8);
  value.writeUInt16LE(secret.length, 24);
  value.writeUInt32LE(crc(secret), 28);
  secret.copy(data, 128);
  for (const slot of [namespace, value]) {
    slot.writeUInt32LE(crc(Buffer.concat([slot.subarray(0, 4), slot.subarray(8)])), 4);
  }
  const rows = await scan(page, makeApp(Buffer.concat([data, Buffer.of(0), data.subarray(0, 160)])));
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'JSON' })).toHaveCount(0);
  await expect(rows.last().getByTestId('content-extract')).toHaveCount(0);
  await rows.first().getByTestId('content-preview').click();
  const preview = page.getByTestId('contents-preview');
  await expect(preview).toContainText('demo / settings');
  await expect(preview).not.toContainText('sample-value');
});
