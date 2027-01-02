import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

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
