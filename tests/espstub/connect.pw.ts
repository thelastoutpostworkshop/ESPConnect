import { expect, test, type Page } from '@playwright/test';

type Scenario = 'usb' | 'uart' | 'blank' | 'invalid' | 'wrong-chip' | 'lost' | 'unplug';

declare global {
  interface Window {
    trial: { commands: number[]; opens: number; closes: number; unplug: () => void };
  }
}

// Only replace Web Serial. The real adapter loads the assembly image and validates every reply.
function installSerial(scenario: Scenario) {
  localStorage.setItem('espconnect-language', 'en');
  const words = (...values: number[]) => {
    const data = new Uint8Array(values.length * 4);
    const view = new DataView(data.buffer);
    values.forEach((n, i) => view.setUint32(4 * i, n, true));
    return data;
  };
  let rx: ReadableStreamDefaultController<Uint8Array>;
  let started = false;
  function send(data: Uint8Array) {
    const bytes = [0xc0];
    for (const b of data) {
      if (b === 0xc0) bytes.push(0xdb, 0xdc);
      else if (b === 0xdb) bytes.push(0xdb, 0xdd);
      else bytes.push(b);
    }
    rx.enqueue(Uint8Array.of(...bytes, 0xc0));
  }

  function write(frame: Uint8Array) {
    // The first bytes (delimiter, direction, opcode) never need SLIP unescaping here.
    const op = frame[2];
    window.trial.commands.push(op);
    function reply(data = new Uint8Array(), value = 0) {
      const status = new Uint8Array(started ? 2 : 4);
      const header = words(1 | (op << 8) | ((data.length + status.length) << 16), value);
      send(Uint8Array.of(...header, ...data, ...status));
    }
    switch (op) {
      case 8: case 13: case 5: case 7: return reply(); // SYNC, SPI_ATTACH, MEM_BEGIN, MEM_DATA
      case 0x14: return reply(words(0, 0, 0, scenario === 'wrong-chip' ? 5 : 9, 0));
      case 10: return reply(undefined, frame[9] === 0x44 ? 0xccddeeff : 0xaabb);
      case 6:
        reply();
        send(new TextEncoder().encode('OHAI'));
        started = true;
        return;
      case 0xe2: return reply(words(0x164068, 9, 1, 0x8000, 0, 0, 0, 0));
      case 0xe9:
        if (scenario === 'lost') return rx.close();
        if (scenario === 'unplug') window.trial.unplug(); // A late reply must never restore the selection.
        return scenario === 'blank' ? reply() : reply(words(0xc000));
      case 0xe3: {
        // Require the discovered offset, escaped on the wire as 00 DB DC 00 00.
        if (frame[9] !== 0 || frame[10] !== 0xdb || frame[11] !== 0xdc) throw Error('Wrong table offset');
        const table = new Uint8Array(3072).fill(0xff);
        table.fill(0, 0, scenario === 'invalid' ? 64 : 32);
        table.set(words(0x50aa, 0x10000, 0x100000));
        table.set(new TextEncoder().encode('trial_factory'), 12);
        return reply(table);
      }
      default: throw Error('Unexpected command ' + op);
    }
  }

  const port = {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    getInfo: () => scenario === 'uart'
      ? { usbVendorId: 0x1a86, usbProductId: 0x55d3 }
      : { usbVendorId: 0x303a, usbProductId: 0x1001 },
    setSignals() {},
    open({ baudRate }: { baudRate: number }) {
      if (baudRate !== 115200 || port.readable) throw Error('Unexpected open');
      window.trial.opens++;
      started = false;
      port.readable = new ReadableStream({ start(controller) { rx = controller; } });
      port.writable = new WritableStream({ write });
    },
    close() {
      window.trial.closes++;
      if (port.readable?.locked || port.writable?.locked) throw Error('Port still locked');
      port.readable = port.writable = null;
    },
  };
  const serial = Object.assign(new EventTarget(), { requestPort: async () => port });
  Object.defineProperty(navigator, 'serial', { value: serial });
  window.trial = {
    commands: [], opens: 0, closes: 0,
    unplug: () => serial.dispatchEvent(Object.assign(new Event('disconnect'), { port })),
  };
}

async function connect(page: Page, scenario: Scenario) {
  await page.addInitScript(installSerial, scenario);
  await page.goto('/');
  await page.getByTestId('connect-btn').click();
}

for (const transport of ['usb', 'uart'] as const) {
  test('shows read-only ' + transport + ' inspection after releasing the port', async ({ page }) => {
    const forbidden: string[] = [];
    page.on('request', request => {
      if (/firmware-writer|tasmota-webserial-esptool|services\/esptoolClient\.ts|third-party\/esp32s3/.test(request.url())) {
        forbidden.push(request.url());
      }
    });
    await connect(page, transport);
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText('ESP32-S3');
    await expect(summary).toContainText(/aa:bb:cc:dd:ee:ff/i);
    await expect(summary).toContainText('Secure Boot');
    await expect(summary).toContainText(/0x164068/i);
    await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
    await expect(page.locator('.app-drawer__list-item').filter({ hasText: 'Flash Tools' }))
      .toHaveClass(/v-list-item--disabled/);
    await page.getByText('Partitions', { exact: true }).click();
    await expect(page.getByRole('row', { name: /Partition Table/ })).toContainText('0xC000');
    await expect(page.getByRole('row', { name: /trial_factory/ })).toContainText('0x10000');
    await page.getByText('Session Log', { exact: true }).click();
    await expect(page.locator('.log-output')).toContainText('Port released.');
    await expect(page.locator('.log-output')).not.toContainText('Ready to flash');
    const { opens, closes, commands } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([1, 1]);
    expect(commands.slice(0, 5)).toEqual([8, 0x14, 10, 10, 13]);
    expect(commands.slice(-4)).toEqual([6, 0xe2, 0xe9, 0xe3]);
    expect(commands).toContain(7);
    expect(commands.slice(5, -4).every(op => op === 5 || op === 7)).toBe(true);
    expect(forbidden).toEqual([]);
    if (transport === 'usb') await page.getByTestId('disconnect-btn').click();
    else await page.evaluate(() => window.trial.unplug());
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.getByTestId('device-summary')).toHaveCount(0);
    expect(await page.evaluate(() => window.trial.closes)).toBe(1);
  });
}

for (const scenario of ['blank', 'invalid'] as const) {
  test('keeps the summary for a responsive board with ' + scenario + ' flash', async ({ page }) => {
    await connect(page, scenario);
    await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
    await page.getByText('Partitions', { exact: true }).click();
    await expect(page.locator('.partitions-empty')).toContainText(
      scenario === 'blank' ? 'No partition table detected' : 'Partition table could not be read',
    );
    if (scenario === 'invalid') {
      await expect(page.locator('.partitions-empty')).toContainText('failed validation');
    }
    await expect(page.locator('.partition-table-row')).toHaveCount(0);
  });
}

test('discards a late response after unplugging during discovery', async ({ page }) => {
  await connect(page, 'unplug');
  await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(1);
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(page.getByTestId('device-summary')).toHaveCount(0);
  expect(await page.evaluate(() => window.trial.commands.at(-1))).toBe(0xe9);
});

for (const scenario of ['wrong-chip', 'lost'] as const) {
  test('stops on ' + scenario + ' without falling back', async ({ page }) => {
    await connect(page, scenario);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(1);
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.getByTestId('device-summary')).toHaveCount(0);
    const { opens, commands } = await page.evaluate(() => window.trial);
    expect(opens).toBe(1);
    if (scenario === 'wrong-chip') expect(commands).toEqual([8, 0x14]);
    else expect(commands.at(-1)).toBe(0xe9);
  });
}
