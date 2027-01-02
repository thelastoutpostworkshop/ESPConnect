import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('damaged image scanning extracts only checked regions on explicit request', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  const bytes = Buffer.alloc(0x10000, 255);
  const boot = Buffer.alloc(304);
  boot.set([0xe9, 1, 2, 0x2f]);
  boot.writeUInt16LE(9, 12);
  boot.writeUInt32LE(256, 28);
  boot[32] = 0x50;
  boot[303] = 0xef ^ 0x50;
  bytes.set(boot, 0x1000);
  bytes.set([0xaa, 0x50], 0x8000);
  await page.getByTestId('open-image').click();
  await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
    name: 'damaged.bin', mimeType: 'application/octet-stream', buffer: bytes,
  });
  const panel = page.getByTestId('image-recovery');
  await expect(page.getByTestId('recovery-scan')).toBeVisible();
  await expect(panel).not.toBeVisible();
  await page.getByTestId('recovery-scan').click();
  await expect(panel.getByTestId('recovery-region')).toHaveCount(2);
  await expect(panel).toContainText('1 of 2 regions passed checks');
  await expect(panel).toContainText('Bootloader');
  await expect(panel).toContainText('Partition table');
  await expect(panel.getByTestId('recovery-download-32768')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await panel.getByTestId('recovery-download-4096').click();
  expect(readFileSync(await (await download).path()).equals(boot)).toBe(true);
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).not.toBeVisible();
  await expect(page.getByTestId('image-file')).toBeVisible();
});
