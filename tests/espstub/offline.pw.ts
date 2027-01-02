import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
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

function program(boot = false) {
  const body = Buffer.alloc(304);
  body.set([0xe9, 1, 2, 0x2f]);
  body.writeUInt32LE(0x408017aa, 4);
  body.writeUInt16LE(23, 12);
  body[23] = 1;
  body.writeUInt32LE(0x42180020, 24);
  body.writeUInt32LE(256, 28);
  if (boot) {
    body[32] = 0x50;
    body.writeUInt32LE(3, 36);
    body.write('v5.5.1', 40);
    body.write('Jan 10 2026 12:05:03', 72);
  } else {
    body.writeUInt32LE(0xabcd5432, 32);
    body.write('5.5.5', 144);
  }
  body[303] = body.subarray(32, 288).reduce((v, b) => v ^ b, 0xef);
  return Buffer.concat([body, createHash('sha256').update(body).digest()]);
}

test('About identifies ESPStub without requiring a board', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation').getByText('About', { exact: true }).click();
  const about = page.getByRole('article', { name: 'About ESPConnect' });
  await expect(about).toContainText('Powered by ESPStub');
  await expect(about.getByRole('link')).toHaveCount(2);
});

test('Offline image identifies C5 applications and bootloaders by content without a board', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  const details = page.getByTestId('binary-details');
  const open = async (buffer: Buffer) => {
    await page.getByTestId('open-image').click();
    await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
      name: 'same.bin', mimeType: 'application/octet-stream', buffer,
    });
    await expect(details).toBeVisible();
  };
  await open(program());
  await expect(page.getByTestId('image-overview')).toContainText('ESP32-C5');
  await expect(page.getByTestId('image-overview')).toContainText('Integrity checks passed');
  await expect(details).toContainText('Application firmware');
  await expect(details).toContainText('ESP32-C5');
  await expect(details).toContainText('5.5.5');
  await expect(details).toContainText('0x42180020');
  await expect(details).toContainText('80 MHz');
  await expect(details).toContainText('4 MiB');
  await expect(page.getByTestId('binary-integrity')).toHaveText('Integrity checks passed');
  for (const title of ['Flash Tools', 'Serial Monitor', 'Partitions', 'Apps']) {
    await expect(page.locator('.app-drawer__list-item').filter({ hasText: title })).toHaveClass(/v-list-item--disabled/);
  }
  await details.getByTestId('segment-jump').click();
  await expect(page.getByTestId('hex-offset').locator('input')).toHaveValue('0x20');
  await page.getByTestId('hex-query').locator('input').fill('5.5.5');
  await page.getByTestId('hex-find').click();
  await expect(page.getByTestId('hex-offset').locator('input')).toHaveValue('0x90');
  const extract = page.waitForEvent('download');
  await page.getByTestId('hex-extract').click();
  expect(readFileSync(await (await extract).path()).toString()).toBe('5.5.5');
  await page.getByTestId('disconnect-btn').click();
  await open(program(true));
  await expect(details).toContainText('Bootloader');
  await expect(details).toContainText('v5.5.1');
  await expect(details).toContainText('Jan 10 2026');
  await page.getByTestId('disconnect-btn').click();
  const bad = program();
  bad[303] ^= 1;
  await open(bad);
  await expect(page.getByTestId('binary-integrity')).toContainText('failed');
  await expect(details).toContainText('Mismatch');
});

for (const [fs, path] of [
  ['LittleFS', '../ESPStub/client/tests/fixtures/littlefs/demo.bin'],
  ['FATFS', '../ESPStub/client/tests/fixtures/fatfs/wl.bin'],
  ['SPIFFS', 'src/tests/fixtures/fs-images/spiffs/spiffs.bin'],
] as const) {
  test('Offline image opens standalone ' + fs + ' directly in the file browser', async ({ page }) => {
    await page.goto('/');
    const panel = page.locator('.v-window-item--active .filesystem-manager');
    const button = (name: string) => panel.getByRole('button', { name, exact: true });
    const open = async (buffer: Buffer) => {
      await page.getByTestId('open-image').click();
      await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
        name: 'volume.bin', mimeType: 'application/octet-stream', buffer,
      });
      await expect(panel).toContainText(fs);
      await expect(panel.locator('tbody tr').first()).toBeVisible();
      await expect(button('Save to Flash')).toHaveCount(0);
    };
    const original = readFileSync(path);
    await open(original);
    const content = Buffer.from('offline ' + fs);
    await panel.locator('.upload-picker input[type=file]').setInputFiles({
      name: 'local.txt', mimeType: 'text/plain', buffer: content,
    });
    await expect(button('Download local.txt')).toBeVisible();
    const pending = page.waitForEvent('download');
    await button('Export modified .bin').click();
    const exported = readFileSync(await (await pending).path());
    expect(exported.length).toBe(original.length);
    await button('Review changes (1)').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Undo /local.txt' }).click();
    await expect(button('Download local.txt')).toHaveCount(0);
    await page.getByTestId('disconnect-btn').click();
    await open(exported);
    const download = page.waitForEvent('download');
    await button('Download local.txt').click();
    expect(readFileSync(await (await download).path()).equals(content)).toBe(true);
    await page.getByTestId('disconnect-btn').click();
    await expect(page.getByTestId('open-image')).toBeVisible();
  });
}

test('Offline image inspects and extracts a backup without Web Serial', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  await page.getByTestId('open-image').click();
  const input = page.getByTestId('image-file').locator('input[type=file]');
  const file = { name: 'local.bin', mimeType: 'application/octet-stream', buffer: backup() };
  await input.setInputFiles({ ...file, buffer: file.buffer.subarray(0, 0x22000) });
  await expect(page.getByTestId('partial-image')).toBeVisible();
  const cut = page.locator('.partition-table-row').filter({ hasText: 'data' }).last();
  await expect(cut.getByTestId('coverage')).toHaveText('Partial');
  await expect(cut.locator('button[aria-label*="ownload"]')).toHaveCount(0);
  await expect(page.locator('.partition-table-row').filter({ hasText: 'factory' }).getByTestId('coverage')).toHaveText('Complete');
  await page.getByTestId('disconnect-btn').click();
  await page.getByTestId('open-image').click();
  await input.setInputFiles(file);
  await expect(page.getByTestId('offline-notice')).toContainText('local.bin');
  await expect(page.getByTestId('image-overview')).toContainText('LittleFS');
  await expect(page.getByTestId('image-overview')).toContainText('factory');
  const row = page.locator('.partition-table-row').filter({ hasText: 'LittleFS' });
  const download = page.waitForEvent('download');
  await row.locator('button[aria-label*="ownload"]').click();
  expect(readFileSync(await (await download).path()).equals(volume)).toBe(true);
  await row.locator('.partition-open').click();
  await expect(page.getByText('hello.txt', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save to Flash' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Actions for hello.txt' }).click();
  await page.getByTestId('fs-edit').click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('textbox').fill('Edited offline');
  await editor.getByRole('button', { name: 'Stage changes' }).click();
  const modified = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export modified .bin' }).first().click();
  const exported = readFileSync(await (await modified).path());
  expect(exported.length).toBe(volume.length);
  expect(exported.equals(volume)).toBe(false);
  await page.getByTestId('rebuild-link').click();
  await expect(page.getByTestId('rebuild-export')).toBeDisabled();
  await page.getByTestId('rebuild-select-0').getByRole('checkbox').check();
  const rebuilt = page.waitForEvent('download');
  await page.getByTestId('rebuild-export').click();
  const expected = Buffer.from(file.buffer);
  exported.copy(expected, 0x20000);
  expect(readFileSync(await (await rebuilt).path()).equals(expected)).toBe(true);
  await page.locator('.app-drawer__list-item').filter({ hasText: 'LittleFS' }).click();
  await page.getByRole('button', { name: 'Review changes (1)' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Undo /hello.txt' }).click();
  await page.getByText('Image details', { exact: true }).first().click();
  await expect(page.getByTestId('image-summary')).toContainText('ESP32-C3');
  await page.getByTestId('image-summary').getByRole('button', { name: 'Partitions' }).click();
  await page.locator('.partition-table-row').filter({ hasText: 'factory' }).locator('.partition-open').click();
  await expect(page.getByText('offline-demo', { exact: true }).first()).toBeVisible();
  await page.getByText('Image health', { exact: true }).first().click();
  await expect(page.getByTestId('image-health')).toContainText('Expected boot application · factory');
  await page.getByTestId('disconnect-btn').click();
  await expect(page.getByTestId('open-image')).toBeVisible();
  await page.getByTestId('compare-backups').click();
  const second = backup();
  exported.copy(second, 0x20000);
  second[0x8000 + 28] = 2; // Same NVS content, changed partition read-only flag.
  await page.getByTestId('backup-1').locator('input[type=file]').setInputFiles(file);
  await page.getByTestId('backup-2').locator('input[type=file]').setInputFiles({ ...file, name: 'new.bin', buffer: second });
  await page.getByRole('dialog').getByRole('button', { name: 'Compare images' }).click();
  const result = page.getByTestId('backup-diff');
  await expect(result).toContainText('Changed · /hello.txt');
  await expect(result).toContainText('Unchanged');
  const report = page.waitForEvent('download');
  await page.getByTestId('compare-export').click();
  const json = readFileSync(await (await report).path(), 'utf8');
  expect(JSON.parse(json)).toBeTruthy();
  expect(json).not.toContain('hello.txt');
  await expect(result.locator('div.mt-3').filter({ hasText: '0x9000' })).toContainText('Changed');
  await expect(result).not.toContainText('Edited offline');
});

test('Work offline opens multiple build components and keeps validation available without Web Serial', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { value: undefined }));
  await page.goto('/');
  await expect(page.getByTestId('connect-btn')).toBeDisabled();
  await expect(page.getByTestId('welcome-connect')).toHaveCount(0);
  const offline = page.getByRole('region', { name: 'Work offline' });
  const open = offline.getByRole('button', { name: 'Open image' });
  await expect(offline.getByRole('button', { name: 'Compare images' })).toBeEnabled();
  const file = { name: 'app.bin', mimeType: 'application/octet-stream', buffer: program() };
  await open.drop({ files: [file, { ...file, name: 'second.bin' }] });
  await expect(page.getByTestId('image-inventory')).toContainText('second.bin');
  await page.getByTestId('build-components').click();
  await expect(page.getByTestId('builder-piece')).toHaveCount(2);
  const merge = page.getByTestId('builder-export');
  await expect(merge).toBeDisabled();
  await page.getByTestId('builder-offset-1').locator('input').fill('0x20000');
  const merged = page.waitForEvent('download');
  await merge.click();
  const bytes = readFileSync(await (await merged).path());
  expect(bytes.length).toBe(4 * 1024 * 1024);
  for (const start of [0x10000, 0x20000]) {
    expect(bytes[start - 1]).toBe(255);
    expect(bytes.subarray(start, start + file.buffer.length).equals(file.buffer)).toBe(true);
  }
  await page.getByTestId('disconnect-btn').click();
  const dialog = page.getByRole('dialog');
  await open.drop({ files: { ...file, buffer: Buffer.alloc(12) } });
  await expect(dialog).toContainText('No supported image found');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await open.drop({ files: file });
  await expect(page.getByTestId('binary-details')).toContainText('ESP32-C5');
  await expect(page.getByTestId('offline-notice')).toContainText('app.bin');
});

test('Connection help explains USB and browser issues without prompting a manual reset', async ({ page }) => {
  await page.goto('/');
  const help = page.getByTestId('connection-help');
  const steps = help.getByRole('list', { includeHidden: true });
  await expect(steps).toBeHidden();
  await help.locator('summary').press('Enter');
  await expect(steps).toBeVisible();
  for (const text of ['charge-only', 'serial monitors', 'USB driver', 'Web Serial']) {
    await expect(steps).toContainText(text);
  }
  await expect(help).not.toContainText(/BOOT|RESET/);
  await expect(page.getByRole('link', { name: 'Watch tutorial' })).toHaveAttribute('target', '_blank');
  await help.locator('summary').press('Space');
  await expect(steps).toBeHidden();
});

test('Home supports keyboard navigation, light mode and narrow screens', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Switch theme' }).click();
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--light/);
  const start = page.getByTestId('welcome-connect');
  await start.focus();
  for (const id of ['open-image', 'compare-backups']) {
    await page.keyboard.press('Tab');
    const card = page.getByTestId(id);
    await expect(card).toBeFocused();
    await expect(card).toHaveCSS('outline-style', 'solid');
    await card.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(card).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('build-image')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('connection-help').locator('summary')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Watch tutorial' })).toBeFocused();
  await page.locator('.language-toggle-btn').click();
  await page.getByText('Français', { exact: true }).click();
  await expect(start).toHaveText('Connecter');
  await expect(start).toHaveAccessibleDescription('La connexion peut redémarrer la carte. Elle n’efface ni le firmware ni vos données.');
  await expect(page.getByRole('heading', { name: 'Travailler hors ligne' })).toBeVisible();
  expect(await page.locator('.device-info-empty').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('Offline image keeps separate drafts when switching between two LittleFS partitions', async ({ page }) => {
  const buffer = backup();
  buffer.copy(buffer, 0x8060, 0x8040, 0x8060);
  buffer.writeUInt32LE(0x30000, 0x8064);
  buffer.write('more', 0x806c);
  volume.copy(buffer, 0x30000);
  await page.goto('/');
  await page.getByTestId('open-image').click();
  await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
    name: 'two.bin', mimeType: 'application/octet-stream', buffer,
  });
  const rows = page.locator('.partition-table-row').filter({ hasText: 'LittleFS' });
  const map = page.locator('.app-drawer__list-item').filter({ hasText: 'Partitions' });
  for (const i of [0, 1]) {
    await rows.nth(i).locator('.partition-open').click();
    await page.getByRole('button', { name: 'Actions for hello.txt' }).click();
    await page.getByTestId('fs-edit').click();
    const editor = page.getByRole('dialog');
    await editor.getByRole('textbox').fill('Draft ' + i);
    await editor.getByRole('button', { name: 'Stage changes' }).click();
    await expect(page.getByTestId('rebuild-link')).toContainText('(' + (i + 1) + ')');
    await map.click();
  }
  await rows.first().locator('.partition-open').click();
  await expect(page.getByRole('button', { name: 'Review changes (1)' })).toBeVisible();
  await page.getByTestId('rebuild-link').click();
  await expect(page.getByTestId('rebuild-draft')).toHaveCount(2);
  await page.getByTestId('rebuild-discard-0').click();
  await page.getByTestId('rebuild-confirm').click();
  await expect(page.getByTestId('rebuild-draft')).toHaveCount(1);
  await expect(page.getByTestId('rebuild-draft')).toContainText('more');
  await page.getByTestId('disconnect-btn').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Offline image exports private reports, a layout CSV, a verified application and a reusable partition archive', async ({ page }) => {
  const buffer = backup();
  const app = program();
  app.copy(buffer, 0x10000);
  await page.goto('/');
  await page.getByTestId('open-image').click();
  const input = page.getByTestId('image-file').locator('input[type=file]');
  await input.setInputFiles({ name: 'private-name.bin', mimeType: 'application/octet-stream', buffer });
  await page.locator('.app-drawer__list-item').filter({ hasText: 'Export image data' }).click();
  const hash = createHash('sha256').update(buffer).digest('hex');
  await expect(page.getByTestId('image-sha256')).toContainText(hash);
  const download = async (id: string) => {
    const saved = page.waitForEvent('download');
    await page.getByTestId(id).click();
    return readFileSync(await (await saved).path());
  };
  const json = (await download('image-report-json')).toString();
  expect(JSON.parse(json)).toMatchObject({ kind: 'backup', sha256: hash });
  expect(json).not.toMatch(/private-name|factory|hello\.txt/);
  expect((await download('image-report-text')).toString()).toContain(hash);
  expect((await download('image-csv')).toString()).toContain('factory');
  expect((await download('image-app-65536')).equals(app)).toBe(true);
  const archive = await download('image-zip');
  await page.getByTestId('disconnect-btn').click();
  await page.getByTestId('open-image').click();
  await input.setInputFiles({ name: 'saved.zip', mimeType: 'application/zip', buffer: archive });
  await expect(page.getByTestId('image-inventory')).toContainText('partition-0x10000.bin');
});

test('rebuild replaces a verified app and exact filesystem without changing other bytes', async ({ page }) => {
  const original = Buffer.alloc(4 * 1024 * 1024, 255);
  backup().copy(original);
  original.fill(255, 0, 0x8000);
  program(true).copy(original, 0x2000);
  original.fill(255, 0x10000, 0x20000);
  original[0x1ff00] = 19;
  original[0x20000 + volume.length - 1] ^= 1;
  const candidate = program();
  await page.goto('/');
  await page.getByTestId('open-image').click();
  await page.getByTestId('image-file').locator('input').setInputFiles({
    name: 'original.bin', mimeType: 'application/octet-stream', buffer: original,
  });
  await page.getByRole('navigation').getByText('Rebuild full image').click();
  const slot = page.getByTestId('replace-slot');
  const file = page.getByTestId('replace-file').locator('input[type=file]');
  await slot.click();
  await page.getByRole('option', { name: /factory/ }).click();
  const load = (buffer: Buffer) => file.setInputFiles({ name: 'update.bin', mimeType: 'application/octet-stream', buffer });
  await load(program(true));
  await expect(page.getByTestId('image-rebuild')).toContainText('Choose a verified application');
  await load(candidate);
  await expect(page.getByTestId('rebuild-draft')).toContainText('ESP32-C5');
  await slot.click();
  await page.getByRole('option', { name: /^data .*0x20000/ }).click();
  await load(volume);
  await expect(page.getByTestId('rebuild-draft')).toHaveCount(2);
  for (const i of [0,1]) await page.getByTestId('rebuild-select-' + i).getByRole('checkbox').check();
  const download = page.waitForEvent('download');
  await page.getByTestId('rebuild-export').click();
  candidate.copy(original, 0x10000);
  original[0x1ff00] = 255;
  volume.copy(original, 0x20000);
  expect(readFileSync(await (await download).path()).equals(original)).toBe(true);
});
