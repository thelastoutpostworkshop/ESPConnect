import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('espconnect-language', 'en');
  });
});

async function connectHappyPath(page: Page) {
  await page.goto('/?e2e=1');
  const connectButton = page.getByTestId('connect-btn');
  await expect(connectButton).toBeEnabled();
  await connectButton.click();

  const status = page.getByTestId('connection-status');
  await expect(status).toContainText('Connected');
}

async function openFlashTools(page: Page) {
  await page.getByText('Flash Tools', { exact: true }).click();
  const toolCard = page.getByTestId('tool-integrity-card');
  await expect(toolCard).toBeVisible();
  return toolCard;
}

test('Connect happy path', async ({ page }) => {
  await connectHappyPath(page);

  const summary = page.getByTestId('device-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('ESP32-S3');
  await expect(summary).toContainText('aa:bb:cc:dd:ee:ff');
});

test('Lost communication during discovery does not report ready to flash', async ({ page }) => {
  await page.goto('/?e2e=1&connectionScenario=lost-communication');
  await page.getByTestId('connect-btn').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Timed out waiting for packet header');
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(page.getByTestId('device-summary')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Got it' }).click();
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await page.getByText('Session Log', { exact: true }).click();
  await expect(page.locator('.log-output')).toContainText('Device communication check failed');
  await expect(page.locator('.log-output')).not.toContainText('Ready to flash');
});

for (const scenario of ['blank-flash', 'partition-read-error']) {
  test(`Responsive device remains connected with ${scenario}`, async ({ page }) => {
    await page.goto(`/?e2e=1&connectionScenario=${scenario}`);
    await page.getByTestId('connect-btn').click();

    await expect(page.getByTestId('device-summary')).toBeVisible();
    await expect(page.getByTestId('connection-status')).toContainText('Connected');
    await page.getByText('Session Log', { exact: true }).click();
    await expect(page.locator('.log-output')).toContainText('Connection established. Ready to flash.');
  });
}

test('Tool happy path', async ({ page }) => {
  await connectHappyPath(page);

  const toolCard = await openFlashTools(page);

  await toolCard.getByLabel('Length (bytes)', { exact: true }).fill('0x1000');
  await toolCard.getByTestId('tool-integrity-run').click();

  const toast = page.getByTestId('toast-container');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('MD5 checksum computed.');

  await expect(toolCard).toContainText('MD5 checksum:');
  await expect(toolCard).toContainText('d41d8cd98f00b204e9800998ecf8427e');
});

test('Disconnect happy path', async ({ page }) => {
  await connectHappyPath(page);

  await page.getByTestId('disconnect-btn').click();

  const status = page.getByTestId('connection-status');
  await expect(status).toContainText('Disconnected');
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect(page.getByTestId('device-summary')).toHaveCount(0);
});

test('Unplugging an idle board returns to the welcome screen without a warning', async ({ page }) => {
  await connectHappyPath(page);
  await page.evaluate(() => navigator.serial.dispatchEvent(new Event('disconnect')));
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(page.getByTestId('connection-recovery')).toHaveCount(0);
  await page.getByText('Session Log', { exact: true }).click();
  await expect(page.locator('.log-output')).toContainText('Serial port disconnected.');
  await expect(page.locator('.log-output')).not.toContainText(/\[ESPConnect-Warn\].*disconnect/i);
});

test('Navigation unlock', async ({ page }) => {
  await connectHappyPath(page);

  await page.getByText('Flash Tools', { exact: true }).click();
  await expect(page.getByTestId('tool-integrity-card')).toBeVisible();

  await page.getByText('Partitions', { exact: true }).click();
  await expect(page.locator('.partition-map')).toBeVisible();
});

test('Maker Tools opens in a new tab and keeps the device view active', async ({ page, context }) => {
  await connectHappyPath(page);
  const url = 'https://thelastoutpostworkshop.github.io/makertools/';
  await context.route(url, route => route.fulfill({ contentType: 'text/html', body: '' }));

  const newTab = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Maker Tools', exact: true }).click();
  await expect(await newTab).toHaveURL(url);
  await expect(page.getByTestId('device-summary')).toBeVisible();
  await expect(page.getByTestId('connection-status')).toContainText('Connected');
});

test('Security facts render', async ({ page }) => {
  await connectHappyPath(page);

  const summary = page.getByTestId('device-summary');
  const warning = summary.getByTestId('device-restrictions');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('Flash Encryption');
  await expect(warning).toContainText('Secure Boot');
  await expect(warning).toContainText('HARD disabled');
  await expect(summary.locator('details[open] > summary')).toHaveText(['Package & Revision', 'Embedded Memory']);
});

test('Serial monitor start/stop', async ({ page }) => {
  await connectHappyPath(page);

  await page.getByRole('navigation').getByText('Serial Monitor', { exact: true }).click();

  const startButton = page.getByRole('button', { name: 'Start', exact: true });
  await expect(startButton).toBeEnabled();
  await startButton.click();

  await expect(startButton).toBeDisabled();
  await expect(page.locator('.monitor-terminal__output')).toContainText('Mock serial');

  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(startButton).toBeEnabled();
});

test('MD5 error path', async ({ page }) => {
  await connectHappyPath(page);

  const toolCard = await openFlashTools(page);
  await toolCard.getByTestId('tool-integrity-run').click();

  await expect(toolCard).toContainText('MD5 calculation failed');
});

test('About shows the installed version, project links and credits without a connection', async ({ page }) => {
  await page.goto('/?e2e=1');
  const nav = page.getByRole('navigation');
  await nav.getByText('About', { exact: true }).click();
  const about = page.getByRole('article', { name: 'About ESPConnect' });
  await expect(about.getByRole('heading', { level: 1 })).toHaveText('ESPConnect');
  await expect(about).toContainText(await nav.locator('.v-list-item-subtitle').first().innerText());
  await expect(about.getByRole('link', { name: 'Watch tutorial' })).toHaveAttribute('href', 'https://youtu.be/-nhDKzBxHiI');
  await expect(about.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', 'https://github.com/thelastoutpostworkshop/ESPConnect');
  await expect(about).not.toContainText('ESPStub');
  await expect(about).toContainText('The Last Outpost Workshop');

  await page.setViewportSize({ width: 320, height: 700 });
  await expect.poll(() => about.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
});

test('Language toggle', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('espconnect-language', 'fr');
  });
  await page.goto('/?e2e=1');

  const connectButton = page.getByTestId('connect-btn');
  await expect(connectButton).toContainText('Connecter');

  await page.locator('.language-toggle-btn').click();
  await page.getByText('English', { exact: true }).click();
  await expect(connectButton).toContainText('Connect');
});

test('Flash tools preset applies offset', async ({ page }) => {
  await connectHappyPath(page);

  await openFlashTools(page);
  const presetSelect = page.getByTestId('flash-preset-select');
  await presetSelect.scrollIntoViewIfNeeded();
  await presetSelect.click({ force: true });
  await page.getByRole('option', { name: /0x10000/ }).click();

  const offsetInput = page.getByTestId('flash-offset-input').locator('input');
  await expect(offsetInput).toHaveValue('0x10000');
});

test('Register read/write', async ({ page }) => {
  await connectHappyPath(page);

  await openFlashTools(page);
  const registerCard = page.getByTestId('tool-register-card');
  await page.getByTestId('register-address-input').locator('input').fill('0x3FF00044');
  await page.getByTestId('register-read-btn').click();

  await expect(registerCard).toContainText('Read 0x3FF00044');
  await expect(registerCard).toContainText('0x9A55A5E1');

  await page.getByTestId('register-value-input').locator('input').fill('0x1234');
  await page.getByTestId('register-write-btn').click();

  await expect(registerCard).toContainText('Wrote 0x00001234');
});

test('Partitions table shows rows', async ({ page }) => {
  await connectHappyPath(page);

  await page.getByText('Partitions', { exact: true }).click();
  await expect.poll(async () => page.locator('.partition-table-row').count()).toBeGreaterThan(2);
});

test('partition shortcuts respect the NVS subtype and select the matching application', async ({ page }) => {
  await connectHappyPath(page);
  await page.getByText('Partitions', { exact: true }).click();
  const nvs = page.getByRole('row').filter({ hasText: 'fat_settings' });
  await expect(nvs.getByRole('button', { name: 'Open files' })).toHaveCount(0);
  await nvs.getByRole('button', { name: 'Inspect NVS' }).click();
  await expect(page.locator('.nvs-inspector__summary')).toContainText('6 pages');
  await page.getByText('Partitions', { exact: true }).click();
  await page.getByRole('button', { name: 'App details' }).click();
  await expect(page.locator('.apps-tab__target')).toContainText('Weather station');
});

test('legacy Apps keeps factory status and the extended descriptor scan', async ({ page }) => {
  await connectHappyPath(page);
  await page.getByText('Apps', { exact: true }).click();
  const card = page.locator('.apps-tab__card');
  await expect(card).toContainText('factory');
  await expect(card.getByText('Active', { exact: true })).toBeVisible();
  await expect(card).toContainText('Weather station');
  await expect(card).toContainText('1.4.7');
  await expect(card).toContainText('0x40381234');
});

test('default NVS Inspector still reads the first partition automatically', async ({ page }) => {
  await connectHappyPath(page);
  await page.getByText('NVS Inspector', { exact: true }).first().click();
  const panel = page.locator('.nvs-inspector');
  await expect(panel.locator('.nvs-inspector__summary')).toContainText('6 pages');
  await expect(panel.getByRole('button', { name: 'Read NVS' })).toBeEnabled();
});

test('Session log updates', async ({ page }) => {
  await connectHappyPath(page);

  await page.getByText('Session Log', { exact: true }).click();
  await expect(page.locator('.log-output')).toContainText('ESPConnect');
});
