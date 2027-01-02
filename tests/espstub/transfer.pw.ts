import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = (format: string) => ({
  buffer: readFileSync('../ESPStub/client/tests/fixtures/' + format + '/demo.bin'),
  name: format + '.bin', mimeType: 'application/octet-stream',
});

test('transfers selected files between offline images and reviews replacements before export', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  await page.getByTestId('open-image').click();
  await page.getByTestId('image-file').locator('input[type=file]').setInputFiles(fixture('fatfs'));
  await page.getByTestId('transfer-open').click();
  await page.getByTestId('transfer-source').locator('input[type=file]').setInputFiles(fixture('littlefs'));
  const files = page.getByTestId('transfer-files');
  await expect(files.getByRole('checkbox', { name: /hello\.txt/ })).toBeDisabled();
  await files.getByRole('checkbox', { name: /data\.bin.*Replace/ }).check();
  await files.getByRole('checkbox', { name: /readme\.txt.*Add/ }).check();
  const review = page.getByTestId('transfer-review');
  await review.click();
  const preview = page.getByTestId('transfer-preview');
  await expect(preview).toContainText('Copy verified');
  await expect(preview).toContainText('/assets/data.bin');
  await expect(preview).toContainText('/assets/docs/readme.txt');
  await page.getByTestId('transfer-back').click();
  await expect(page.getByTestId('transfer-export')).toHaveCount(0);
  await files.getByRole('checkbox', { name: /data\.bin/ }).uncheck();
  await review.click();
  await expect(preview).toContainText('/assets/docs/readme.txt');
  await expect(preview).not.toContainText('/assets/data.bin');
  const pending = page.waitForEvent('download');
  await page.getByTestId('transfer-export').click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe('fatfs-edited.bin');
  const output = readFileSync(await file.path());
  expect(output.length).toBe(fixture('fatfs').buffer.length);
  expect(output.includes(Buffer.from('Nested file\n'))).toBe(true);
  await page.getByTestId('transfer-close').click();
  await page.getByTestId('disconnect-btn').click();
  await page.getByTestId('open-image').click();
  await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({ ...fixture('fatfs'), buffer: output });
  const table = page.locator('.v-window-item--active .filesystem-manager tbody');
  await table.getByText('assets', { exact: true }).click();
  await table.getByText('docs', { exact: true }).click();
  await expect(table).toContainText('readme.txt');
  await expect(table).toContainText('flight-recorder-Ω.txt');
});
