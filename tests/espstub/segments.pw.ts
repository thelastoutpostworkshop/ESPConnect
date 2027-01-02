import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

function firmware(addresses = [0x3c150020, 0x40374000, 0x40374020]) {
  const header = Buffer.alloc(24);
  header.set([0xe9, addresses.length]);
  header.writeUInt32LE(0x40374020, 4);
  header.writeUInt16LE(9, 12);
  const parts = addresses.map((address, index) => {
    const row = Buffer.alloc(40, index + 1);
    row.writeUInt32LE(address);
    row.writeUInt32LE(32, 4);
    return row;
  });
  const bytes = Buffer.concat([header, ...parts]);
  const footer = Buffer.alloc(16 - bytes.length % 16);
  footer[footer.length - 1] = 0xef;
  return Buffer.concat([bytes, footer]);
}

async function open(page: Page, buffer: Buffer) {
  await page.goto('/');
  await page.getByTestId('open-image').click();
  await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
    name: 'demo.bin', mimeType: 'application/octet-stream', buffer,
  });
  await expect(page.getByTestId('binary-integrity')).toContainText('passed');
}

test('segment map matches the table and downloads only the selected payload', async ({ page }) => {
  const bytes = firmware();
  await open(page, bytes);
  const details = page.getByTestId('binary-details');
  await expect(details.getByTestId('segment-type')).toHaveText(['DROM', 'IRAM', 'IRAM']);
  await expect(details.getByTestId('segment-load')).toHaveText(['Flash mapped', 'Copied to RAM', 'Copied to RAM']);
  await expect(details.getByTestId('segment-totals')).toContainText('64 B');
  await expect(details.locator('tr').filter({ has: page.getByTestId('segment-entry') })).toContainText('0x40374020');
  const map = details.getByTestId('segment-block');
  expect(await map.nth(1).evaluate(e => e.style.background)).toBe(await map.nth(2).evaluate(e => e.style.background));
  const download = page.waitForEvent('download');
  await details.getByTestId('segment-download').nth(1).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('segment-1-IRAM-0x48.bin');
  expect(readFileSync(await file.path())).toEqual(bytes.subarray(72, 104));
  await map.nth(1).focus();
  await expect(map.nth(1)).toHaveAccessibleName(/IRAM.*0x48/);
  await map.nth(1).press('Enter');
  await expect(page.getByTestId('hex-offset').locator('input')).toHaveValue('0x48');
});
