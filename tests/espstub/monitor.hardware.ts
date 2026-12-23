// Run explicitly from ESPStub with its tsx loader and local lab configuration.
// This file is outside the browser suite. It resets a real board and never sends application input.
import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { inspectBoard } from '../../tools/espstubTrial';
import type { InspectionReader } from '../../src/services/deviceBackend';
import type { MonitorCommands } from '../../src/services/serialMonitor';
import { BootCheck, bootSummary } from '../../../ESPStub/scripts/boot-check.mjs';
import { findDevice, NodePort, samePath, transportOf } from '../../../ESPStub/scripts/node-port.mjs';
import { ManualResetPort } from '../../../ESPStub/scripts/manual-reset.mjs';

type Board = { path: string; transport: 'usb' | 'uart'; bootMarkers: string[] };

async function checkMonitor(reader: InspectionReader, address: number, markers: string[], disconnect: boolean) {
  const stop = new AbortController();
  const output = new EventEmitter();
  const boot = new BootCheck(markers, stop.signal);
  let commands: MonitorCommands | undefined;
  boot.start(output);
  const running = reader.monitor({
    baudRate: 115200,
    signal: stop.signal,
    onReady: value => { commands = value; },
    onData: bytes => { output.emit('data', bytes); },
  });
  const confirmBoot = async () => {
    const observation = await Promise.race([boot.finish(), running.then(() => undefined)]);
    assert.equal(bootSummary(observation, markers).status, 'confirmed');
  };
  try {
    await confirmBoot();
    assert(commands && reader.diagnostics);
    await assert.rejects(reader.diagnostics.read(address), /in progress/);
    if (!disconnect) {
      boot.start(output);
      await commands.reset();
      await confirmBoot();
    }
  } finally {
    if (disconnect) await reader.close();
    stop.abort();
    assert.equal(await running, 'stopped');
  }
  await assert.rejects(commands.reset());
}

let phase = 'select a lab board';
async function run(path: string, manual: boolean, marker?: string) {
  const device = await findDevice(path);
  let bootMarkers: string[];
  if (marker) {
    // A one-off board does not need to join the default S3 hardware suite.
    assert.ok(transportOf(device), 'Unsupported serial interface');
    bootMarkers = [marker];
  } else {
    const config = new URL('../../../ESPStub/boards.local.json', import.meta.url);
    const boards: Board[] = JSON.parse(readFileSync(config, 'utf8'));
    const matches = boards.filter(board => samePath(board.path, path));
    assert.equal(matches.length, 1);
    assert.equal(transportOf(device), matches[0].transport);
    bootMarkers = matches[0].bootMarkers;
  }
  const controller = new AbortController();
  const { signal } = controller;
  process.once('SIGINT', () => controller.abort());
  const boot = new BootCheck(bootMarkers, signal);
  const port = manual ? new ManualResetPort(device, boot, signal) : new NodePort(device, boot);
  // The manual adapter listens for the ROM banner at 115200.
  const initialRate = manual ? 115200 : device.productId?.toLowerCase() === '7523' ? 460800 : 921600;
  let rate = initialRate;
  const inspect = () => inspectBoard(port as unknown as SerialPort, signal, () => {}, () => rate);
  function released(checkBoot: boolean) {
    assert(!port.readable && !port.writable && !port.serial?.isOpen);
    if (checkBoot) assert.equal(bootSummary(port.boot, bootMarkers).status, 'confirmed');
  }

  phase = 'initial inspection';
  const { reader, table, esp, flashId, transport } = await inspect();
  assert(reader?.diagnostics && table.status === 'ok');
  released(true);
  assert.equal(transport, transportOf(device));
  const preset = esp.chipId === 0 ? 'GPIO_STRAP_REG' : 'GPIO_DATE_REG';
  const sample = reader.diagnostics.registers.find(entry => entry.name === preset);
  assert(sample);
  const { address } = sample;
  assert.equal(address, esp.chipId === 0 ? 0x3ff44038 : esp.chipId === 9 ? 0x600046fc : 0x600916fc);
  try {
    phase = 'read register from the detected chip';
    assert(Number.isInteger(await reader.diagnostics.read(address)));
    released(true);
    phase = 'start, reset and stop';
    await checkMonitor(reader, address, bootMarkers, false);
    released(false);
    phase = 'read the verified partition table after Stop';
    rate = manual ? initialRate : 460800;
    const [bytes] = await reader.readFlash({
      mode: 'regions', fromTable: true, ranges: [{ offset: table.tableOffset, length: 3072 }],
      signal, onProgress: () => {},
    });
    assert('bytes' in table && table.bytes instanceof Uint8Array && Buffer.from(bytes).equals(table.bytes));
    released(true);
    phase = 'restart and disconnect';
    await checkMonitor(reader, address, bootMarkers, true);
    released(false);
    await assert.rejects(reader.diagnostics.read(address), { name: 'AbortError' });
  } finally {
    await reader.close();
  }

  phase = 'reconnect and compare the device';
  rate = initialRate;
  const next = await inspect();
  await next.reader?.close();
  released(true);
  assert.equal(next.esp.chipId, esp.chipId);
  assert.equal(next.esp.macAddress, esp.macAddress);
  assert.equal(next.flashId, flashId);
  assert.deepEqual(next.table, table);
  console.log(`PASS (${esp.chipName} ${transport}) inspection, monitor, reset, stop, readback, disconnect and reconnect`);
}

const args = process.argv.slice(2);
const manual = args.at(-1) === '--manual-reset';
if (manual) args.pop();
if (args.length !== 1 && !(args.length === 3 && args[1] === '--boot-marker' && args[2])) {
  console.error('Specify PORT [--boot-marker TEXT] [--manual-reset].');
  process.exitCode = 2;
} else {
  run(args[0], manual, args[2]).catch(() => {
    // Driver and assertion messages may contain identifiers, partition data or device output.
    console.error(`FAIL during ${phase}`);
    process.exitCode = 1;
  });
}
