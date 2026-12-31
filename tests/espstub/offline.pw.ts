import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const volume = readFileSync('../ESPStub/client/tests/fixtures/littlefs/demo.bin');
function backup() {
  const image = Buffer.alloc(0x40000, 255);
  function partition(i: number, label: string, type: number, sub: number, offset: number, size: number) {
    const row = Buffer.alloc(32);
    row.set([0xaa, 0x50, type, sub]);
    row.writeUInt32LE(offset, 4);
    row.writeUInt32LE(size, 8);
    row.write(label, 12);
    row.copy(image, 0x8000 + 32 * i);
  }
  partition(0, 'nvs', 1, 2, 0x9000, 0x4000);
  partition(1, 'factory', 0, 0, 0x10000, 0x10000);
  partition(2, 'data', 1, 0x82, 0x20000, volume.length);
  image.fill(0, 0, 24);
  image.set([0xe9, 1]);
  image.writeUInt16LE(5, 12);
  image.fill(0, 0x10000, 0x10200);
  image.copy(image, 0x10000, 0, 24);
  image.writeUInt32LE(256, 0x10000 + 28);
  image.writeUInt32LE(0xabcd5432, 0x10020);
  image.write('offline-demo', 0x10050);
  volume.copy(image, 0x20000);
  return image;
}

test('Offline image inspects and extracts a backup without Web Serial', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  await page.getByTestId('open-image').click();
  const input = page.getByTestId('image-file').locator('input[type=file]');
  const file = { name: 'local.bin', mimeType: 'application/octet-stream', buffer: backup() };
  await input.setInputFiles({ ...file, buffer: file.buffer.subarray(0, 0x22000) });
  await expect(page.getByText(/Cannot open this backup/)).toBeVisible();
  await input.setInputFiles(file);
  await expect(page.getByTestId('offline-notice')).toContainText('local.bin');
  const row = page.locator('.partition-table-row').filter({ hasText: 'LittleFS' });
  const download = page.waitForEvent('download');
  await row.locator('button[aria-label*="ownload"]').click();
  expect(readFileSync(await (await download).path()).equals(volume)).toBe(true);
  await row.locator('.partition-open').click();
  await expect(page.getByText('hello.txt', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save to Flash' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit hello.txt' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('textbox').fill('Edited offline');
  await editor.getByRole('button', { name: 'Stage changes' }).click();
  const modified = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export modified .bin' }).first().click();
  const exported = readFileSync(await (await modified).path());
  expect(exported.length).toBe(volume.length);
  expect(exported.equals(volume)).toBe(false);
  await page.getByRole('button', { name: 'Review changes (1)' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Undo /hello.txt' }).click();
  await page.getByText('Image details', { exact: true }).first().click();
  await expect(page.getByTestId('image-summary')).toContainText('ESP32-C3');
  await page.getByTestId('image-summary').getByRole('button', { name: 'Partitions' }).click();
  await page.locator('.partition-table-row').filter({ hasText: 'factory' }).locator('.partition-open').click();
  await expect(page.getByText('offline-demo', { exact: true }).first()).toBeVisible();
  await page.getByTestId('disconnect-btn').click();
  await expect(page.getByTestId('open-image')).toBeVisible();
  await page.getByTestId('compare-backups').click();
  const second = backup();
  exported.copy(second, 0x20000);
  second[0x8000 + 28] = 2; // Same NVS content, changed partition read-only flag.
  await page.getByTestId('backup-1').locator('input[type=file]').setInputFiles(file);
  await page.getByTestId('backup-2').locator('input[type=file]').setInputFiles({ ...file, name: 'new.bin', buffer: second });
  await page.getByRole('dialog').getByRole('button', { name: 'Compare backups' }).click();
  const result = page.getByTestId('backup-diff');
  await expect(result).toContainText('Changed · /hello.txt');
  await expect(result).toContainText('Unchanged');
  await expect(result.locator('div.mt-3').filter({ hasText: '0x9000' })).toContainText('Changed');
  await expect(result).not.toContainText('Edited offline');
});
