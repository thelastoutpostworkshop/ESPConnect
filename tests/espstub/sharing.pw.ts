import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('prepares a local sharing copy with a review of cleared and retained data', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  await page.getByTestId('open-image').click();
  const bytes = Buffer.alloc(0x30000, 255);
  for (const [i, name] of ['settings', 'panic', 'factory'].entries()) {
    const offset = [0x9000, 0xd000, 0x10000][i];
    const length = [0x4000, 0x1000, 0x10000][i];
    const row = Buffer.alloc(32);
    row.set([0xaa, 0x50, i === 2 ? 0 : 1, [2, 3, 0][i]]);
    row.writeUInt32LE(offset, 4);
    row.writeUInt32LE(length, 8);
    row.write(name, 12);
    row.copy(bytes, 0x8000 + i * 32);
    bytes.write('sample', offset + length - 8);
  }
  bytes.write('trailing content', 0x21000);
  await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
    name: 'private-source.bin', mimeType: 'application/octet-stream', buffer: bytes,
  });
  await page.getByTestId('overview-exports').click();
  await page.getByTestId('sharing-open').click();
  await expect(page.getByTestId('sharing-warning')).toContainText('may still contain private data');
  const verify = page.getByTestId('sharing-review');
  const download = page.getByTestId('sharing-download');
  await expect(verify).toBeDisabled();
  await expect(download).toHaveCount(0);
  await expect(page.getByRole('dialog').getByRole('checkbox')).toHaveCount(2);
  await page.getByTestId('sharing-select-' + 0x9000).getByRole('checkbox').check();
  await verify.click();
  await expect(page.getByTestId('sharing-verified')).toContainText('espconnect-copy.bin');
  await expect(page.getByTestId('sharing-removed')).toContainText('settings');
  await expect(page.getByTestId('sharing-kept')).toContainText(['panic', 'factory']);
  const pending = page.waitForEvent('download');
  await download.click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe('espconnect-copy.bin');
  const expected = Buffer.from(bytes);
  expected.fill(0xff, 0x9000, 0xd000);
  expect(readFileSync(await file.path()).equals(expected)).toBe(true);
});
