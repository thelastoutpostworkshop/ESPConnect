import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

function firmware(value: number) {
  const bytes = Buffer.alloc(48);
  bytes.set([0xe9, 1]);
  bytes[28] = 4;
  bytes[32] = value;
  bytes[47] = 0xef ^ value;
  return bytes;
}

async function compare(page: Page, a: Buffer, b: Buffer) {
  await page.getByTestId('compare-backups').click();
  for (const [i, buffer] of [a, b].entries()) {
    await page.getByTestId('backup-' + (i + 1)).locator('input[type=file]').setInputFiles({
      name: 'snapshot-' + i + '.bin', mimeType: 'application/octet-stream', buffer,
    });
  }
  await page.getByRole('dialog').getByRole('button', { name: 'Compare images' }).click();
  await expect(page.getByTestId('image-diff')).toBeVisible();
}

test('Local comparison navigates synchronized byte changes and drops them on reselection', async ({ page }) => {
  await page.goto('/');
  await compare(page, firmware(1), firmware(2));
  await expect(page.getByTestId('diff-firmware')).toContainText('48 B');
  await expect(page.getByTestId('diff-hex')).toHaveCount(0);
  await page.getByTestId('diff-open').click();
  const viewer = page.getByTestId('diff-hex');
  await expect(viewer.getByTestId('diff-offset')).toHaveText('0x20');
  await expect(viewer.locator('.before .current')).toHaveText('01');
  await expect(viewer.locator('.after .current')).toHaveText('02');
  await viewer.getByTestId('diff-next').click();
  await expect(viewer.getByTestId('diff-offset')).toHaveText('0x2F');
  await expect(viewer.getByTestId('diff-next')).toBeDisabled();
  await viewer.getByTestId('diff-prev').click();
  await expect(viewer.getByTestId('diff-prev')).toBeDisabled();
  await viewer.getByRole('button', { name: 'Close' }).click();
  await page.getByTestId('backup-2').locator('input[type=file]').setInputFiles({
    name: 'fresh.bin', mimeType: 'application/octet-stream', buffer: firmware(4),
  });
  await expect(page.getByTestId('image-diff')).toHaveCount(0);
});

test('Text comparison reveals modified file contents only on request and leaves them out of JSON', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  const original = readFileSync('../ESPStub/client/tests/fixtures/littlefs/demo.bin');
  await page.getByTestId('open-image').click();
  await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
    name: 'demo.bin', mimeType: 'application/octet-stream', buffer: original,
  });
  await page.getByRole('button', { name: 'Actions for hello.txt' }).click();
  await page.getByTestId('fs-edit').click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('textbox').fill('Unpublished settings');
  await editor.getByRole('button', { name: 'Stage changes' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export modified .bin' }).first().click();
  const changed = readFileSync(await (await download).path());
  await page.getByRole('button', { name: 'Review changes (1)' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Undo /hello.txt' }).click();
  await page.getByTestId('disconnect-btn').click();
  await compare(page, original, changed);
  await expect(page.getByTestId('backup-diff')).not.toContainText('Unpublished settings');
  await page.getByTestId('diff-usage').locator('summary').click();
  await expect(page.getByTestId('diff-usage').locator('table')).toBeVisible();
  await page.getByTestId('diff-text').click();
  const viewer = page.getByTestId('diff-text-view');
  await expect(viewer).toContainText('Hello, ESPStub!');
  await expect(viewer).toContainText('Unpublished settings');
  await viewer.getByRole('button', { name: 'Close' }).click();
  const report = page.waitForEvent('download');
  await page.getByTestId('compare-export').click();
  expect(readFileSync(await (await report).path(), 'utf8')).not.toMatch(/hello\.txt|Unpublished|ESPStub/);
});
