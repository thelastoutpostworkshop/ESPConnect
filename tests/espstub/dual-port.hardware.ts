// Run from the sibling ESPStub checkout. Each inspection resets the H2.
// Deliberately switch immediately, without the boot observer's extra wait.
import { strict as assert } from 'node:assert';
import { uartBaudRates } from '../../../ESPStub/client/src/assembly';
import { inspectBoard } from '../../tools/espstubTrial';
import { findDevice, NodePort, transportOf } from '../../../ESPStub/scripts/node-port.mjs';

let phase = 'validate UART and native USB paths';
async function run(uart: string, usb: string) {
  assert.equal(transportOf(await findDevice(uart)), 'uart');
  assert.equal(transportOf(await findDevice(usb)), 'usb');
  const signal = new AbortController().signal;

  async function inspect(path: string, baud: number, readRegister = false) {
    const transport = path === uart ? 'uart' : 'usb';
    phase = `${transport} inspection at ${baud}`;
    const port = new NodePort(await findDevice(path), undefined);
    const device = await inspectBoard(port as unknown as SerialPort, signal, () => {}, () => baud);
    const { reader, table, esp, flashId } = device;
    try {
      assert.equal(device.transport, transport);
      assert.equal(esp.chipId, 16);
      assert(esp.macAddress && reader && table.status === 'ok');
      if (readRegister) {
        phase = 'UART ROM register read';
        assert(reader.diagnostics);
        const date = reader.diagnostics.registers.find(entry => entry.name === 'GPIO_DATE_REG');
        assert(date && Number.isInteger(await reader.diagnostics.read(date.address)));
      }
      return { mac: esp.macAddress, flashId, table };
    } finally {
      await reader?.close();
      assert(!port.readable && !port.writable && !port.serial?.isOpen);
    }
  }

  const expected = await inspect(usb, 115200);
  for (const baud of uartBaudRates) {
    assert.deepEqual(await inspect(uart, baud), expected);
    assert.deepEqual(await inspect(usb, 115200), expected);
    console.log(`PASS H2 UART ${baud} to native USB`);
  }
  assert.deepEqual(await inspect(uart, 921600, true), expected);
  assert.deepEqual(await inspect(usb, 115200), expected);
  console.log('PASS H2 UART register read to native USB');
}

if (process.argv.length !== 4) {
  console.error('Specify the CH343 UART and native USB ports of the same ESP32-H2.');
  process.exitCode = 2;
} else {
  run(process.argv[2], process.argv[3]).catch(() => {
    // Assertions and driver errors may include identifiers or table contents.
    console.error(`FAIL during ${phase}`);
    process.exitCode = 1;
  });
}
