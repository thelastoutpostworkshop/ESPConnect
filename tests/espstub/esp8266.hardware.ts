// Run from ESPStub. Each operation reopens the selected UART and resets the board.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { inspectBoard } from '../../tools/espstubTrial';
import { findDevice, NodePort, transportOf } from '../../../ESPStub/scripts/node-port.mjs';
import { uartBaudRates } from '../../../ESPStub/client/src/assembly';
import { usesRomBaudChange } from '../../../ESPStub/client/src/auto';

let phase = 'select an ESP8266 UART';

async function run(path: string, rate: number) {
  const device = await findDevice(path);
  assert.equal(transportOf(device), 'uart');
  const adapter = new NodePort(device);
  const opens: number[] = [];
  // Web Serial closes and reopens the port to change speed. Hide Node's in-place update.
  const port = {
    getInfo: () => adapter.getInfo(),
    get readable() { return adapter.readable; },
    get writable() { return adapter.writable; },
    open({ baudRate, bufferSize }: SerialOptions) {
      opens.push(baudRate);
      return adapter.open({ baudRate, bufferSize });
    },
    setSignals({ dataTerminalReady, requestToSend }: SerialOutputSignals = {}) {
      return adapter.setSignals({ dataTerminalReady, requestToSend });
    },
    close: () => adapter.close(),
  } as SerialPort;
  const rates = rate !== 115200 && usesRomBaudChange(port.getInfo()) ? [115200, rate] : [rate];
  function released() {
    assert(!adapter.readable && !adapter.writable && !adapter.serial?.isOpen);
    assert.deepEqual(opens.splice(0), rates);
  }

  const cancel = new AbortController();
  process.once('SIGINT', () => cancel.abort());
  const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(60000)]);
  phase = 'detect and inspect';
  const { esp, metadata, table, reader, transport, flashBytes } = await inspectBoard(port, signal, () => {}, () => rate);
  try {
    released();
    assert.equal(transport, 'uart');
    assert.equal(esp.chipId, 0x8266);
    assert(esp.macAddress && metadata.macAddress === esp.macAddress);
    assert(metadata.description === 'ESP8266EX' || metadata.description === 'ESP8285');
    assert(metadata.crystalFreq === 26 || metadata.crystalFreq === 40);
    assert.deepEqual(esp.securityFacts, []);
    assert.deepEqual(table, { status: 'unavailable', reason: 'unsupported' });
    assert(reader && !reader.programmer && !reader.diagnostics);
    assert(flashBytes && flashBytes >= 8192 && flashBytes <= (reader.flashReadLimit ?? 0x1000000));

    phase = 'read first sector and unaligned tail';
    const ranges = [{ offset: 0, length: 4096 }, { offset: flashBytes - 137, length: 137 }];
    const files = await reader.readFlash({ mode: 'regions', ranges, fromTable: false, signal, onProgress() {} });
    released();
    assert.equal(files.length, ranges.length);
    for (const [index, range] of ranges.entries()) {
      phase = index ? 'check tail MD5' : 'check first-sector MD5';
      assert.equal(files[index].length, range.length);
      const digest = await reader.flashMd5(range, false, signal);
      released();
      assert.equal(digest, createHash('md5').update(files[index]).digest('hex'));
    }
  } finally {
    await reader?.close();
  }
  console.log(`PASS ${metadata.description} at ${rate} bps, ${metadata.crystalFreq} MHz, ${flashBytes} bytes, two verified ranges`);
}

const [path, baud, ...extra] = process.argv.slice(2);
const rate = uartBaudRates.find(value => value === Number(baud));
if (!path || !rate || extra.length) {
  console.error(`Specify PORT BAUD. Supported rates: ${uartBaudRates.join(', ')}.`);
  process.exitCode = 2;
} else {
  run(path, rate).catch(() => {
    // Exclude board identifiers, flash data and application output from the log.
    console.error(`FAIL during ${phase}`);
    process.exitCode = 1;
  });
}
