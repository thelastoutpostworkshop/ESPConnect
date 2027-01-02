import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { USB_BRIDGE_CAPABILITIES } from '../../src/constants/usb';
import { uartFirmware as s3UartFirmware } from '../../../ESPStub/client/src/firmware-uart';
import { esp32UartFirmware } from '../../../ESPStub/client/src/firmware-esp32-uart';
import { esp8266UartFirmware } from '../../../ESPStub/client/src/firmware-esp8266-uart';
import { esp32UartWriterFirmware } from '../../../ESPStub/client/src/firmware-esp32-writer-uart';
import { h2Firmware } from '../../../ESPStub/client/src/firmware-h2';
import { h2UartFirmware } from '../../../ESPStub/client/src/firmware-h2-uart';
import { h2WriterFirmware } from '../../../ESPStub/client/src/firmware-h2-writer';
import { h2UartWriterFirmware } from '../../../ESPStub/client/src/firmware-h2-writer-uart';
import { c3Firmware } from '../../../ESPStub/client/src/firmware-c3';
import { c3UartFirmware } from '../../../ESPStub/client/src/firmware-c3-uart';
import { c3WriterFirmware } from '../../../ESPStub/client/src/firmware-c3-writer';
import { c3UartWriterFirmware } from '../../../ESPStub/client/src/firmware-c3-writer-uart';
import { c6Firmware } from '../../../ESPStub/client/src/firmware-c6';
import { c6UartFirmware } from '../../../ESPStub/client/src/firmware-c6-uart';
import { c6WriterFirmware } from '../../../ESPStub/client/src/firmware-c6-writer';
import { c6UartWriterFirmware } from '../../../ESPStub/client/src/firmware-c6-writer-uart';

type TrialChip = 'ESP8266' | 'ESP32' | 'ESP32-S3' | 'ESP32-H2' | 'ESP32-C3' | 'ESP32-C6';

const riscvChips = [
  {
    target: 'ESP32-H2', name: 'H2', module: 'h2', crystal: '32 MHz',
    usbName: 'ESP32-H2 (revision v0.1)', uartName: 'ESP32-H2 (revision v0.1)',
    usb: h2Firmware, uart: h2UartFirmware, writer: h2WriterFirmware, uartWriter: h2UartWriterFirmware,
  },
  {
    target: 'ESP32-C3', name: 'C3', module: 'c3', crystal: '40 MHz',
    usbName: 'ESP32-C3 (QFN32) (revision v1.13)', uartName: 'ESP32-C3 (QFN32) (revision v0.4)',
    usb: c3Firmware, uart: c3UartFirmware, writer: c3WriterFirmware, uartWriter: c3UartWriterFirmware,
  },
  {
    target: 'ESP32-C6', name: 'C6', module: 'c6', crystal: '40 MHz',
    usbName: 'ESP32-C6FH4 (revision v0.1)', uartName: 'ESP32-C6 (revision v0.13)',
    usb: c6Firmware, uart: c6UartFirmware, writer: c6WriterFirmware, uartWriter: c6UartWriterFirmware,
  },
] as const;

const classicChip = {
  target: 'ESP32', name: 'classic ESP32', module: 'esp32',
  uart: esp32UartFirmware, uartWriter: esp32UartWriterFirmware,
} as const;
const additionalChips = [...riscvChips, classicChip] as const;

type Scenario =
  | 'cp2102-esp8266-framing-uart' | 'cp2102-esp8266-framing-after-sync-uart'
  | 'flash-esp8266-uart' | 'cp2102-esp8285-uart' | 'cp2102-esp8266-mac-uart'
  | 'cp2102-uart' | 'cp2102-assisted-uart'
  | 'nvs-assisted-uart' | 'lfs-assisted-uart' | 'flash-assisted-uart' | 'classic-stale-assisted-uart'
  | 'flash-swap-assisted-uart' | 'flash-bad-crc-assisted-uart' | 'monitor-assisted-uart'
  | 'classic-baud-rejected-uart' | 'classic-baud-mismatch-uart'
  | 'classic-ch343-assisted-uart' | 'classic-later-timeout-uart'
  | 'classic-assisted-uart' | 'classic-silent-uart' | 'connect-timeout-usb' | 'security-timeout-uart'
  | 'once-assisted-uart' | 'repeat-assisted-uart' | 'classic-download-uart' | 'classic-ch343-uart' | 'classic-magic-uart' | 'classic-zero-uart' | 'classic-encrypted-uart' | 'classic-unstable-uart'
  | 'usb' | 'uart' | 'blank' | 'invalid' | 'wrong-chip' | 'lost' | 'unplug'
  | 'no-selection' | 'changed-board' | 'changed-table' | 'changed-flash' | 'apps-unplug'
  | 'skipped-prefix' | 'pause-apps' | 'native-open-error-uart' | 'native-unplug-uart'
  | 'monitor-usb' | 'monitor-uart' | 'monitor-busy' | 'monitor-swap' | 'monitor-timeout-uart' | 'monitor-connect-busy'
  | 'monitor-connect-timeout-uart' | 'monitor-close-failed'
  | 'register-enabled' | 'register-restore'
  | 'flash-uart' | 'flash-blank' | 'flash-pause-uart' | 'flash-mismatch' | 'flash-bad-crc'
  | 'flash-transient-crc' | 'flash-transient-crc-uart' | 'flash-transient-crc-swap-uart' | 'flash-second-pass-crc-uart'
  | 'flash-program-uart' | 'flash-chip-swap' | 'flash-erase' | 'flash-erase-uart' | 'flash-protected'
  | 'flash-corrupt' | 'flash-stop' | 'flash-swap' | 'flash-unplug'
  | 'nvs-usb' | 'nvs-uart' | 'nvs-protected' | 'nvs-changed' | 'nvs-unplug'
  | 'nvs-format' | 'nvs-pause'
  | 'spi-usb' | 'spi-uart' | 'spi-table-changed' | 'spi-format' | 'spi-pause' | 'spi-changed' | 'spi-unplug'
  | 'lfs-32-usb' | 'erased-mxic-usb' | 'create-32-usb' | 'flash-32-uart' | 'flash-32-legacy-uart'
  | 'create-usb' | 'create-uart' | 'spi-readonly' | 'spi-many'
  | 'lfs-usb' | 'lfs-uart' | 'lfs-baud-uart' | 'lfs-protected' | 'lfs-format' | 'lfs-pause' | 'lfs-v21'
  | 'lfs-missing' | 'lfs-changed' | 'lfs-unplug' | 'lfs-split' | 'lfs-cancel-refresh'
  | 'fat-usb' | 'fat-uart' | 'fat-format' | 'fat-pause' | 'fat-missing' | 'fat-changed' | 'fat-unplug';

declare global {
  interface Window {
    trial: {
      commands: number[];
      uploads: number[][];
      swapChip: () => void;
      selectPort: (transport: 'uart' | 'usb') => void;
      reads: [number, number][];
      pauseAt?: number;
      hashes: [number, number][];
      erasedChecks: [number, number][];
      mutations: [number, number][];
      volumeImage: () => string;
      changeVolumeTail: () => void;
      registers: number[][];
      classicReads: number[];
      signals: boolean[][];
      monitorTx: number[];
      monitorResets: number;
      emitText: (text: string) => void;
      endStream: () => void;
      requests: number;
      // Physical Web Serial handles, including both sides of a ROM baud change.
      baudRates: number[];
      closedRates: number[];
      // Logical sessions, so the fixture's board changes occur between operations.
      opens: number;
      closes: number;
      unplug: () => void;
      replug: () => void;
      resume?: () => void;
    };
  }
}

// A small synthetic flash with a non-default table, a gap and a free tail.
// Build it independently of the adapter so every downloaded byte can be checked.
function flashImage(blank = false) {
  const image = Buffer.alloc(0x20000);
  for (let i = 0; i < image.length; i++) image[i] = i ^ (i >> 8) ^ (i >> 16);
  image.fill(0xff, 0xc000, 0xd000);
  if (!blank) {
    const entry = (at: number, subtype: number, offset: number, name: string) => {
      image.fill(0, at, at + 32);
      image.writeUInt16LE(0x50aa, at);
      image[at + 2] = 1;
      image[at + 3] = subtype;
      image.writeUInt32LE(offset, at + 4);
      image.writeUInt32LE(0x1000, at + 8);
      image.write(name, at + 12);
    };
    entry(0xc000, 2, 0xd000, 'settings');
    entry(0xc020, 1, 0x11000, 'calibration');
  }
  return image;
}

type FlashFixture = { image: string; digest: number[] };

// Only replace Web Serial. The real adapter loads the assembly image and validates every reply.
type BridgeFixture = {
  info: { usbVendorId?: number; usbProductId?: number };
  // Undefined means the ROM synchronizes directly at the requested speed.
  transferRate?: number;
};

type SerialOverrides = { bridge?: BridgeFixture; jedec?: number; resetBanner?: string[] };

function installSerial({ scenario, target, volumes, flash, bridge, jedec, resetBanner }: SerialOverrides & {
  scenario: Scenario; target: TrialChip; volumes?: string[]; flash?: FlashFixture;
}) {
  // All native USB targets share the same port identifiers, MAC and flash.
  let chipId = { 'ESP8266': 0x8266, 'ESP32': 0, 'ESP32-S3': 9, 'ESP32-H2': 16, 'ESP32-C3': 5, 'ESP32-C6': 13 }[target];
  const esp8266 = () => chipId === 0x8266;
  const h2OrC6 = () => chipId === 16 || chipId === 13;
  const riscvEntry = () => chipId === 5 ? 0x40380000 : h2OrC6() ? 0x40800000 : undefined;
  const macBase = () => chipId === 0 ? 0x3ff5a004 : chipId === 5 ? 0x60008844 : h2OrC6() ? 0x600b0844 : 0x60007044;
  const chip = flash && Uint8Array.from(atob(flash.image), char => char.charCodeAt(0));
  // Exercise the fixed GET_PARTITIONS command and the alternate-table READ_FLASH guard.
  const tableAddress = scenario === 'nvs-assisted-uart' ? 0x8000 : 0xc000;
  // The same upper partitions can be advertised with a different chip or raw flash ID.
  const largeFlashId = scenario.startsWith('flash-32-') ? 0x1970ef : scenario === 'create-32-usb' ? 0x1940c8
    : scenario === 'lfs-32-usb' || scenario === 'erased-mxic-usb' ? 0x3980c2 : undefined;
  // Keep two distinct sectors at the 16 MiB boundary, independent of the low flash fixture.
  const boundary = scenario === 'flash-32-uart' ? new Uint8Array(8192).fill(0x5a).fill(0xa5, 4096) : undefined;
  const littlefsBase = largeFlashId ? 0x1910000 : 0x320000;
  let passes = 0;
  let followUpSyncs = 0;
  let heldReads: (() => void)[] | undefined;
  const [demo, empty, little20, little21] = (volumes ?? []).map(image => Uint8Array.from(atob(image), char => char.charCodeAt(0)));
  localStorage.setItem('espconnect-language', 'en');
  const words = (...values: number[]) => {
    const data = new Uint8Array(values.length * 4);
    const view = new DataView(data.buffer);
    values.forEach((n, i) => view.setUint32(4 * i, n, true));
    return data;
  };
  let rx: ReadableStreamDefaultController<Uint8Array>;
  let failedStream: ReadableStream<Uint8Array> | null = null;
  function framingError() {
    // Chrome replaces only the readable stream. The port and writer stay open.
    failedStream = port.readable;
    rx.error(new DOMException('Framing error', 'FramingError'));
    port.readable = new ReadableStream({ start(controller) { rx = controller; } });
    rx.enqueue(encoder.encode('private boot banner\n'));
  }
  let started = false;
  let downloadMode = false;
  let resetAsserted = false;
  let monitoring = false;
  let changePending = false;
  let recheck: (number | 'security')[] | undefined;
  function send(data: Uint8Array) {
    const bytes = [0xc0];
    for (const b of data) {
      if (b === 0xc0) bytes.push(0xdb, 0xdc);
      else if (b === 0xdb) bytes.push(0xdb, 0xdd);
      else bytes.push(b);
    }
    rx.enqueue(Uint8Array.of(...bytes, 0xc0));
  }

  const encoder = new TextEncoder();
  // A 2.5 MiB FAT16 fixture with a fragmented file. Create it inside the test
  // page to avoid passing a multi-megabyte image through Playwright.
  function fat16(wearLevelled: boolean) {
    const block = 4096;
    const data = new Uint8Array((wearLevelled ? 648 : 640) * block);
    const start = wearLevelled ? block : 0;
    const view = new DataView(data.buffer, start);
    data.set([0xeb, 0xfe, 0x90], start);
    view.setUint16(11, 512, true); // 512-byte sectors
    view.setUint8(13, 1); // sectors per cluster
    view.setUint16(14, 1, true); // reserved sector
    view.setUint8(16, 1); // FAT copies
    view.setUint16(17, 16, true); // one root sector
    view.setUint16(19, 5120, true);
    view.setUint8(21, 0xf8);
    view.setUint16(22, 20, true); // FAT sectors
    view.setUint16(510, 0xaa55, true);
    view.setUint32(512, 0xfffffff8, true);
    const root = 21 * 512;
    data.set(encoder.encode('TEST    BIN'), start + root);
    view.setUint8(root + 11, 0x20);
    const order = [4500, 3, 2048];
    view.setUint16(root + 26, order[0], true);
    view.setUint32(root + 28, 1155, true);
    for (const [i, id] of order.entries()) {
      view.setUint16(512 + 2 * id, order[i + 1] ?? 0xffff, true);
      const pos = start + (22 + id - 2) * 512;
      data.fill(0x41 + i, pos, pos + 512);
    }
    if (wearLevelled) {
      // One spare, 640 logical blocks, two three-block journals and the configuration.
      data.fill(0xff, 0, block);
      data.fill(0xff, 641 * block);
      for (const sector of [641, 644]) {
        const state = data.subarray(sector * block, sector * block + 64);
        state.fill(0);
        state.set(words(0, 641, 0, 0, 16, block, 2, 1234));
        state.set(words(crc(state.subarray(0, 60))), 60);
      }
      const config = data.subarray(-block);
      config.set(words(0, data.length, block, block, 16, 16, 2, 32));
      config.set(words(crc(config.subarray(0, 32))), 32);
    }
    return data;
  }

  // Four 4 KiB blocks. Every first page holds lookup entries and the signature.
  function spiffsImage(greeting?: string) {
    const image = new Uint8Array(0x4000).fill(0xff);
    const view = new DataView(image.buffer);
    for (let block = 0; block < 4; block++) view.setUint16(block * 4096 + 252, 0x529 ^ 256, true);
    if (!greeting) return image;
    function page(n: number, id: number, span: number) {
      view.setUint16(Math.floor(n / 16) * 4096 + (n % 16 - 1) * 2, id, true);
      const start = n * 256;
      view.setUint16(start, id, true);
      view.setUint16(start + 2, span, true);
      image[start + 4] = id & 0x8000 ? 0xf8 : 0xfc;
      return start;
    }
    function file(id: number, path: string, bytes: Uint8Array, refs: number[]) {
      const header = page(id, 0x8000 | id, 0);
      view.setUint32(header + 8, bytes.length, true);
      image[header + 12] = 1;
      image.set(encoder.encode(path + '\0'), header + 13);
      refs.forEach((number, span) => {
        view.setUint16(header + 49 + span * 2, number, true);
        image.set(bytes.subarray(span * 251, (span + 1) * 251), page(number, id, span) + 5);
      });
    }
    file(1, '/hello.txt', encoder.encode(greeting), [19]);
    file(2, '/docs/empty.txt', new Uint8Array(), []);
    file(3, '/docs/sub/data.bin', Uint8Array.from({ length: 533 }, (_, i) => (37 * i + 11) % 256), [49, 4, 17]);
    return image;
  }

  const volumesByOffset = scenario === 'erased-mxic-usb' ? [
    // The upper S3 partition and a second volume with an identical erased prefix but one programmed byte.
    { offset: 0x1910000, subtype: 0x82, label: 'spiffs', image: new Uint8Array(0x6c0000).fill(0xff) },
    { offset: 0x1fd0000, subtype: 0x83, label: 'littlefs', image: new Uint8Array(0x10000).fill(0xff, 0, -1) },
  ] : scenario.startsWith('create-') ? [
    { offset: scenario === 'create-32-usb' ? 0x1ff0000 : 0x320000, subtype: 0x82, label: 'blank', image: new Uint8Array(0x10000).fill(0xff) },
  ] : scenario.startsWith('spi-') ? [
    { offset: 0x320000, subtype: 0x83, label: 'littlefs', image: spiffsImage('First snapshot\n') },
    { offset: 0x330000, subtype: 0x81, label: 'fat', image: new Uint8Array(0x10000).fill(0xff) },
    { offset: 0x340000, subtype: 0x82, label: 'spiffs', image: new Uint8Array(0x10000) },
    { offset: 0x350000, subtype: 0x82, label: 'scratch', image: spiffsImage() },
    ...(scenario === 'spi-uart' ? [{ offset: 0x360000, subtype: 0x81, label: 'fat12', image: demo }] : []),
    ...(scenario === 'spi-many' ? Array.from({ length: 6 }, (_, i) => ({
      offset: 0x360000 + i * 0x10000, subtype: 0x82, label: 'application-' + (i + 1), image: spiffsImage(),
    })) : []),
  ] : scenario.startsWith('fat-') ? [
    { offset: 0x320000, subtype: 0x81, label: 'fat12', image: demo },
    // A FAT16 volume in a LittleFS slot and a LittleFS volume in a FAT slot.
    { offset: 0x340000, subtype: 0x83, label: 'fat16', image: fat16(scenario === 'fat-usb') },
    { offset: 0x600000, subtype: 0x81, label: 'little20', image: little20 },
    { offset: 0x610000, subtype: 0x83, label: 'little21', image: little21 },
    ...(scenario === 'fat-format' ? [{ offset: 0x640000, subtype: 0x81, label: 'scratch', image: empty }] : []),
  ] : [];

  // The editor cases target the same first partition used by the reader.
  // Keep writes confined to its backing array, including for wear-levelled FAT.
  const volume = scenario.startsWith('lfs-') ? demo : volumesByOffset[0]?.image;
  const volumeBase = scenario.startsWith('lfs-') ? littlefsBase : volumesByOffset[0]?.offset;

  function storage(offset: number) {
    if (boundary && offset >= 0xfff000) return { image: boundary, start: offset - 0xfff000 };
    if (chip) return { image: chip, start: offset };
    return { image: volume, start: offset - volumeBase };
  }

  function partitionTable() {
    const table = new Uint8Array(3072).fill(0xff);
    function entry(at: number, type: number, subtype: number, offset: number, size: number, label: string) {
      table.fill(0, at, at + 32);
      table.set(words(0x50aa | (type << 16) | (subtype << 24), offset, size), at);
      table.set(encoder.encode(label), at + 12);
    }
    // A single small application fits even the 256 KiB capacity fixture.
    if (jedec !== undefined && !largeFlashId) {
      entry(0, 0, 0, 0x10000, 0x10000, 'trial_factory');
      return table;
    }
    const changed = (scenario === 'changed-table' || scenario === 'spi-table-changed') && window.trial.opens > 1;
    entry(0, 1, 0, 0xd000, 0x2000, 'otadata');
    entry(32, 0, 0, 0x10000, 0x100000, 'trial_factory');
    entry(64, 0, 0x10, 0x110000, 0x100000, 'trial_a');
    entry(96, 0, 0x11, 0x210000, 0x100000, changed ? 'replaced' : 'trial_b');
    if (scenario.startsWith('nvs-')) {
      // Give a misleading label to data/nvs_keys. Neither it nor encrypted data/nvs is eligible.
      entry(128, 1, 4, 0x310000, 0x1000, 'nvs');
      entry(160, 1, 2, 0x311000, 0x1000, 'sealed');
      table[160 + 28] = 1;
      if (scenario !== 'nvs-protected') {
        const replaced = scenario === 'nvs-changed' && window.trial.opens > 1;
        entry(192, 1, 2, 0x312000, 0x1000, replaced ? 'replaced' : 'settings');
        entry(224, 1, 0x87, 0x313000, 0x1000, 'factory_cal');
      }
    }
    if (scenario.startsWith('lfs-')) {
      entry(128, 1, 2, 0x310000, 0x1000, 'littlefs'); // NVS with a misleading name.
      entry(160, 1, 0x83, 0x311000, 0xf000, 'sealed');
      table[160 + 28] = 1;
      if (scenario !== 'lfs-protected') {
        const changed = scenario === 'lfs-changed' && window.trial.opens > 2;
        // A LittleFS image in an ESP32 partition marked as SPIFFS.
        entry(192, 1, 0x82, littlefsBase, demo.length, changed ? 'replaced' : 'spiffs');
        entry(224, 1, 0x83, littlefsBase + demo.length, empty.length, 'scratch');
      }
    }
    if (volumesByOffset.length) {
      entry(128, 1, 2, 0x310000, 0x1000, 'fatfs'); // A misleading NVS label.
      entry(160, 1, 0x81, 0x311000, 0xf000, 'sealed');
      table[160 + 28] = 1;
      const replaced = (scenario === 'fat-changed' || scenario === 'spi-changed') && window.trial.opens > 2;
      volumesByOffset.forEach(({ offset, subtype, label, image }, i) =>
        entry(192 + i * 32, 1, subtype, offset, image.length, replaced && !i ? 'replaced' : label));
      if (scenario === 'spi-readonly') {
        table[192 + 28] = 2;
        table[224 + 28] = 2;
      }
    }
    if (scenario === 'invalid') table[32] = 0;
    if (scenario === 'skipped-prefix') table[32 + 28] = 1; // Encrypted factory partition.
    return table;
  }

  // NVS and ESP-IDF wear levelling use the same CRC seed.
  function crc(data: Uint8Array, c = 0) {
    for (const b of data) {
      c ^= b;
      for (let i = 0; i < 8; i++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
    }
    return ~c >>> 0;
  }

  // Synthetic plaintext NVS v2. Use the ESP-IDF CRC seed for page, item and payload checks.
  function nvsPage(text: string) {
    const page = new Uint8Array(4096).fill(0xff);
    page.set(words(0xfffffffe, 12)); // ACTIVE, sequence 12
    page[8] = scenario === 'nvs-format' && window.trial.opens === 5 ? 0xfc : 0xfe;
    page.set(words(crc(page.subarray(4, 28))), 28);
    page[32] = 0xaa; // The first four slots are written.
    function item(slot: number, ns: number, type: number, span: number, key: string, value: Uint8Array) {
      const offset = 64 + 32 * slot;
      const entry = page.subarray(offset, offset + 32);
      entry.set([ns, type, span, 0xff]);
      entry.set(encoder.encode(key + '\0'), 8);
      entry.set(value, 24);
      entry.set(words(crc(Uint8Array.of(...entry.subarray(0, 4), ...entry.subarray(8)))), 4);
    }
    item(0, 0, 1, 1, 'lab_station', Uint8Array.of(1));
    item(1, 1, 4, 1, 'sample_count', words(42));
    const payload = encoder.encode(text + '\0');
    item(2, 1, 0x21, 2, 'sample_title', words(0xffff0000 | payload.length, crc(payload)));
    page.set(payload, 64 + 3 * 32);
    if (scenario === 'nvs-format') {
      if (window.trial.opens === 3) page[64 + 32 + 4] ^= 1; // Unreadable item CRC.
      if (window.trial.opens === 4) page[64 + 3 * 32] ^= 1; // Bad payload CRC.
      if (window.trial.opens === 6) page.fill(0xff);
    }
    return page;
  }

  // A writer command's CRC may itself contain SLIP escapes.
  function commandBody(frame: Uint8Array, checkCrc = false) {
    const payload: number[] = [];
    for (let i = 1; i < frame.length - 1; i++) {
      if (frame[i] !== 0xdb) payload.push(frame[i]);
      else if (frame[++i] === 0xdc) payload.push(0xc0);
      else if (frame[i] === 0xdd) payload.push(0xdb);
      else throw Error('Bad SLIP escape');
    }
    const packet = Uint8Array.from(payload);
    const header = new DataView(packet.buffer);
    const body = packet.slice(8);
    if (body.length !== header.getUint16(2, true)) throw Error('Unexpected length');
    if (checkCrc && crc(Uint8Array.of(...packet.subarray(0, 4), ...body), -1) !== header.getUint32(4, true)) {
      throw Error('Bad writer CRC');
    }
    return body;
  }

  function commandWords(frame: Uint8Array, count: number) {
    const body = commandBody(frame);
    if (body.length !== count * 4) throw Error('Unexpected command length');
    const view = new DataView(body.buffer);
    return Array.from({ length: count }, (_, i) => view.getUint32(4 * i, true));
  }

  // Expand a raw LZ4 sector independently of the encoder, including overlapping matches.
  function expandSector(input: Uint8Array) {
    const output = new Uint8Array(4096);
    let src = 0, dst = 0;
    function length(n: number) {
      if (n === 15) {
        while (input[src] === 255) { n += 255; src++; }
        n += input[src++];
      }
      return n;
    }
    while (src < input.length) {
      const token = input[src++];
      const literal = length(token >> 4);
      if (src + literal > input.length) throw Error('Truncated literal');
      output.set(input.subarray(src, src + literal), dst);
      src += literal;
      dst += literal;
      if (src === input.length) break;
      const distance = input[src++] | (input[src++] << 8);
      const end = dst + length(token & 15) + 4;
      if (!distance || distance > dst || end > output.length) throw Error('Invalid match');
      for (; dst < end; dst++) output[dst] = output[dst - distance];
    }
    if (dst !== output.length || src !== input.length) throw Error('Incomplete sector');
    return output;
  }

  function flashRange(frame: Uint8Array): [number, number] {
    const [offset, length] = commandWords(frame, 2);
    return [offset, length];
  }

  function readFlash(frame: Uint8Array) {
    const [offset, length] = flashRange(frame);
    window.trial.reads.push([offset, length]);
    if (largeFlashId && offset === 0x1ffffff && length === 1 && scenario !== 'create-32-usb') {
      // The 32 MiB writer must prove it can read the last address, even for a low write.
      return scenario === 'flash-32-legacy-uart' ? new Uint8Array() : Uint8Array.of(0xff);
    }
    if (chip) {
      const { image, start } = storage(offset);
      if (start + length > image.length) throw Error('Read beyond flash');
      const bytes = image.slice(start, start + length);
      if (offset === 0) {
        passes++;
        if (scenario === 'flash-mismatch' && passes === 2) bytes[0] ^= 1;
      }
      return bytes;
    }
    if (offset === tableAddress && length === 3072) return partitionTable();
    if (offset === (chipId === 0 ? 0x1000 : 0) && length === 24) {
      return scenario === 'blank' ? new Uint8Array(length).fill(0xff) : words(0x03e9, 0x40381234, 0, chipId, 0, 0);
    }
    const base = offset & ~0xfff;
    if (scenario.startsWith('nvs-') && (base === 0x312000 || base === 0x313000)) {
      if (scenario === 'nvs-unplug') window.trial.unplug();
      const value = base === 0x313000 ? 'Factory fixture' : window.trial.opens === 2 ? 'North fixture' : 'South fixture';
      return nvsPage(value).slice(offset - base, offset - base + length);
    }
    if (scenario.startsWith('lfs-') && offset >= littlefsBase) {
      const opens = window.trial.opens;
      const scratch = offset >= littlefsBase + demo.length;
      const start = offset - littlefsBase - (scratch ? demo.length : 0);
      const image = scratch ? empty : demo;
      if (start + length > image.length) throw Error('Out of bounds filesystem read');
      if (scenario === 'lfs-unplug' && opens === 3) window.trial.unplug();
      const data = image.slice(start, start + length);
      // Erase the newer root block. The earlier valid revision has no files.
      if (scenario === 'lfs-missing' && opens === 3 && base === 0x321000) data.fill(0xff);
      if (scenario === 'lfs-format') {
        if (opens === 3 && (start === 0 || start === 4096)) data[0] ^= 1; // Both metadata CRCs fail.
        if (opens === 4) data.fill(0xff);
        if (opens === 5) return spiffsImage().slice(start, start + length);
      }
      return data;
    }
    if (volumesByOffset.length && offset >= 0x320000) {
      const partition = volumesByOffset.find(p => offset >= p.offset && offset + length <= p.offset + p.image.length);
      if (!partition) throw Error('Out of bounds filesystem read');
      const start = offset - partition.offset;
      const opens = window.trial.opens;
      // Reformat after Connect, keeping the label, size and subtype.
      let image = partition.image;
      if (scenario === 'fat-format' && opens === 5) image = little20;
      if (scenario === 'spi-format' && partition.offset === 0x320000) {
        if (opens === 5) image = empty; // FAT12
        if (opens === 6) image = spiffsImage('Fresh snapshot\n');
      }
      const data = image.slice(start, start + length);
      if ((scenario === 'fat-unplug' || scenario === 'spi-unplug') && opens === 3) window.trial.unplug();
      if (scenario === 'spi-format' && opens === 3 && start === 3 * 4096) data[252] ^= 1; // Last block's magic.
      if (scenario === 'fat-format' && opens === 3 && start === 4096) data[5] ^= 1; // FAT copies disagree.
      if ((scenario === 'fat-format' || scenario === 'spi-format') && opens === 4) data.fill(0xff);
      if (scenario === 'fat-missing' && opens === 3 && start === 3 * 4096) data[0] = 0xe5; // Delete hello.txt.
      return data;
    }
    if (length === 304 && scenario === 'usb' && [0x10000,0x110000,0x210000].includes(offset)) {
      const bytes = new Uint8Array(length);
      bytes.set([0xe9, 1, 2, 0x2f]);
      bytes.set(words(0x40380000), 4);
      bytes.set(words(9), 12);
      bytes.set(words(0x3c000020, 256, 0xabcd5432), 24);
      bytes[303] = bytes.subarray(32,288).reduce((v,b) => v ^ b, 0xef);
      if (offset !== 0x110000) bytes[40]++;
      return bytes;
    }
    if (length === 176) {
      if (offset === 0x10000) return new Uint8Array(length).fill(0xff);
      if (offset === 0x110000 || offset === 0x210000) {
        const prefix = new Uint8Array(length);
        // Image header, first segment header, then esp_app_desc_t through idf_ver.
        const entry = chipId === 0 ? 0x40081234 : h2OrC6() ? 0x40801234 : 0x40381234;
        const segment = chipId === 0 ? 0x3f400020 : h2OrC6() ? 0x42000020 : 0x3c000020;
        prefix.set(words(0x03e9, entry, 0, chipId, 0, 0, segment, 256, 0xabcd5432));
        if (scenario === 'skipped-prefix' && offset === 0x110000) prefix.fill(0, 32, 36);
        prefix.set(encoder.encode('1.4.7'), 32 + 16);
        prefix.set(encoder.encode(offset === 0x110000 ? 'Beacon' : 'Weather station'), 32 + 48);
        prefix.set(encoder.encode('09:31:12'), 32 + 80);
        prefix.set(encoder.encode('Jan 15 2026'), 32 + 96);
        prefix.set(encoder.encode('v5.4.0'), 32 + 112);
        return prefix;
      }
    }
    if (length === 32 && (offset === 0xd000 || offset === 0xe000)) {
      const record = new Uint8Array(length).fill(0xff);
      if (offset === 0xe000 && scenario === 'apps-unplug') window.trial.unplug();
      if (offset === 0xe000 && scenario === 'no-selection') return record;
      // CRC 0x55f63774 belongs to sequence 2. The newer sequence 3 must be rejected.
      record.set(words(offset === 0xd000 ? 3 : 2));
      record.set(words(2, 0x55f63774), 24);
      return record;
    }
    throw Error('Unexpected flash range ' + offset + '/' + length);
  }

  const registers = new Map([
    [0x3ff44004, 0x80], // Original ESP32 GPIO_OUT_REG.
    [0x600916fc, 0xa1234567], [0x60091004, 0x80], [0x600910ec, 0x10], // GPIO_PIN30 is C6-only here.
    [0x60000004, 0x80001234], [0x60004554, 0x500], [0x600046fc, 0xa1234567],
    [0x60004020, scenario === 'register-enabled' ? 2 : 0], [0x60004558, 0x100], [0x60004004, 0x80],
  ]);

  function write(frame: Uint8Array) {
    if (monitoring) {
      window.trial.monitorTx.push(...frame);
      return;
    }
    // The first bytes (delimiter, direction, opcode) never need SLIP unescaping here.
    const op = frame[2];
    window.trial.commands.push(op);
    if (changePending) throw Error('Command before switching the Web Serial rate');
    if (window.trial.commands.at(-2) === 0xea && (started || op !== 8)) {
      throw Error('Expected a fresh ROM SYNC on a reopened port');
    }
    if (recheck?.length) {
      const expected = recheck.shift();
      if (expected === 'security' ? op !== 0x14 : op !== 10 || commandWords(frame, 1)[0] !== expected) {
        throw Error('Expected pinned identity checks after reopening');
      }
    }
    function reply(data = new Uint8Array(), value = 0) {
      const status = new Uint8Array(started || esp8266() ? 2 : 4);
      const header = words(1 | (op << 8) | ((data.length + status.length) << 16), value);
      send(Uint8Array.of(...header, ...data, ...status));
    }
    switch (op) {
      case 8:
        if (transferRate && window.trial.baudRates.at(-1) !== 115200) throw Error('Expected SYNC at 115200');
        if (scenario === 'cp2102-esp8266-framing-uart' && window.trial.commands.length === 1) {
          // The boot banner can invalidate the active reader before the first ROM reply.
          return framingError();
        }
        if (scenario.endsWith('-assisted-uart') && window.trial.commands.length <= 5) return;
        if (scenario === 'repeat-assisted-uart' && window.trial.opens === 2 && ++followUpSyncs <= 5) return;
        if (scenario === 'classic-later-timeout-uart' && window.trial.opens > 1) return;
        if (scenario === 'classic-silent-uart' || scenario === 'connect-timeout-usb') return;
        if (scenario === 'monitor-connect-timeout-uart' && window.trial.opens === 1) return;
        if (scenario === 'monitor-timeout-uart' && window.trial.opens === 3) return;
        return reply();
      case 0x0f: { // ESP8266 changes baud in the RAM inspector. Other targets change it in ROM.
        const [rate, previous] = commandWords(frame, 2);
        if (started !== esp8266() || window.trial.baudRates.at(-1) !== 115200 ||
            rate !== transferRate || previous !== (esp8266() ? 115200 : 0)) {
          throw Error('Invalid UART baud change');
        }
        if (scenario === 'classic-baud-rejected-uart') return send(words(0x40f01, 0, 0x501));
        changePending = true;
        return reply();
      }
      case 2: { // ESP8266 initializes SPI with a zero-length FLASH_BEGIN.
        if (!esp8266() || started || commandWords(frame, 4).join(',') !== '0,0,1024,0') {
          throw Error('Unsafe FLASH_BEGIN');
        }
        return reply();
      }
      case 13: return reply(); // SPI_ATTACH
      case 5: { // MEM_BEGIN
        const [, , block, address] = commandWords(frame, 4);
        if (esp8266() && block !== 1024) throw Error('Unexpected ESP8266 RAM block');
        if (riscvEntry() !== undefined && address !== riscvEntry()) throw Error('Unexpected RISC-V load address');
        window.trial.uploads.push([]);
        return reply();
      }
      case 7: // MEM_DATA
        window.trial.uploads.at(-1)!.push(...commandBody(frame).subarray(16));
        return reply();
      case 0x14: {
        if (scenario === 'security-timeout-uart') return;
        if (chipId === 0 && scenario !== 'classic-zero-uart') {
          // The original ROM repeats INVALID_RECV_MSG with the preceding SYNC opcode.
          for (let i = 0; i < 8; i++) send(words(0x40801, 0, 0x501));
          return;
        }
        const flags = scenario === 'flash-protected' && window.trial.opens > 1 ? 1 : 0;
        return reply(words(flags, 0, 0, scenario === 'wrong-chip' ? 0xffff : chipId, 0));
      }
      case 10: {
        const [address] = commandWords(frame, 1);
        if (esp8266()) {
          if (address === 0x40001000) return reply(undefined, 0xfff0c101);
          if (address === 0x3ff00050) return reply(undefined, 0xff000000);
          if (address === 0x3ff00054) return reply(undefined, 0xddee);
          if (address === 0x3ff0005c) return reply(undefined, 0xaabbcc);
          throw Error('Unexpected ESP8266 register');
        }
        if (address === 0x40001000 || chipId === 0) {
          window.trial.classicReads.push(address);
          if (address === 0x40001000) return reply(undefined,
            chipId === 0 && scenario !== 'classic-magic-uart' ? 0x00f01d83 : 0x6921506f);
          if (address === 0x3ff5a000) {
            const changed = scenario === 'classic-unstable-uart' && window.trial.classicReads.length > 3;
            return reply(undefined, scenario === 'classic-encrypted-uart' ? 1 << 20 : changed ? 1 : 0);
          }
          if (address === 0x3ff5a018) return reply(undefined, scenario === 'flash-protected' && window.trial.opens > 1 ? 1 << 4 : 0);
          if (address === 0x3ff40014) return reply(undefined, Math.round(40_000_000 / window.trial.baudRates.at(-1)!));
          if (address === 0x3ff5a00c) return reply(undefined, 0xa000);
          if (address === 0x3ff5a010) return reply(undefined, 0x1200);
        }
        const mac = macBase();
        if (address === mac) return reply(undefined, 0xccddeeff);
        const changed = (scenario === 'classic-baud-mismatch-uart' && window.trial.baudRates.at(-1) === 460800) ||
          (scenario === 'changed-board' && window.trial.opens > 1) ||
          ((scenario === 'flash-swap' || scenario === 'flash-transient-crc-swap-uart') && window.trial.opens > 2) ||
          (scenario === 'flash-swap-assisted-uart' && window.trial.opens > 1) ||
          (scenario === 'monitor-swap' && window.trial.opens === 3);
        if (address === mac + 4) return reply(undefined, changed ? 0xaabc : 0xaabb);
        window.trial.registers.push([address]);
        if (started || !registers.has(address)) throw Error('Unexpected READ_REG');
        return reply(undefined, registers.get(address));
      }
      case 9: {
        const [address, value, mask, delay] = commandWords(frame, 4);
        window.trial.registers.push([address, value, mask, delay]);
        const allowed = chipId === 0 ? [] : chipId === 5 ? [0x600046fc] : h2OrC6() ? [0x600916fc] : [0x600046fc, 0x60004004];
        if (started || !allowed.includes(address)) throw Error('Unexpected WRITE_REG');
        // Acknowledge the restore but leave the test value in place to exercise read-back verification.
        if (scenario !== 'register-restore' || window.trial.commands.filter(op => op === 9).length === 1)
          registers.set(address, ((registers.get(address)! & ~mask) | (value & mask)) >>> 0);
        return reply();
      }
      case 6:
        if (riscvEntry() !== undefined && commandWords(frame, 2)[1] !== riscvEntry()) throw Error('Unexpected RISC-V entry');
        reply();
        send(new TextEncoder().encode('OHAI'));
        started = true;
        return;
      case 0xea:
        if (chipId !== 0 || !started || commandBody(frame).length) throw Error('Unexpected RETURN_TO_ROM');
        return reply(); // Keep the stub status format until the host closes this handle.
      case 0xe1:
        if (!started || tableAddress !== 0x8000 || commandBody(frame).length) throw Error('Unexpected table request');
        return reply(partitionTable());
      case 0xec:
        if (!esp8266() || !started || commandBody(frame).length) throw Error('Unexpected GET_MAC');
        if (scenario === 'cp2102-esp8266-framing-after-sync-uart') return framingError();
        return reply(words(0xff000000, 0xddee, scenario === 'cp2102-esp8266-mac-uart' ? 0xaabbcd : 0xaabbcc));
      case 0xe2: {
        const changed = (scenario === 'changed-flash' && window.trial.opens > 1) ||
          (scenario === 'classic-stale-assisted-uart' && window.trial.commands.includes(0xe9));
        const flashId = jedec ?? largeFlashId ?? (chip ? 0x114068 : volumesByOffset.length ? 0x174068 : 0x164068);
        if (esp8266()) {
          const embedded = scenario === 'cp2102-esp8285-uart';
          const divider = Math.round((embedded ? 80_000_000 : 52_000_000) / window.trial.baudRates.at(-1)!);
          return reply(words(flashId, chipId, 1, 0, 0, divider, embedded ? 0x10000 : 0, 0));
        }
        if (chipId === 0) return reply(words(changed ? 0x164069 : flashId, 0, 1, 0x8000,
          0xa000, 0x01100000, 0x80000000, 0)); // Dual-core ESP32 rev 3.1
        if (chipId === 5) {
          // C3 splits the minor revision across W3 and W5. Use 0.4 over UART and 1.13 over USB.
          const revision = port === uartPort ? [4 << 18, 0, 0, 0]
            : [(1 << 27) | (5 << 18), 1, (1 << 24) | (1 << 23), 1];
          return reply(words(changed ? 0x164069 : flashId, chipId, 1, 0x8000, ...revision));
        }
        // H2 uses BLK1 W3 for flash capacity. On C6 bits 24..26 select the package instead.
        const identity = chipId === 16 ? [(1 << 24) | (1 << 18), 0]
          : chipId === 13 ? (scenario === 'uart' ? [13 << 18, 0] : [(1 << 24) | (1 << 18), 1]) : [0, 0];
        return reply(words(changed ? 0x164069 : flashId, chipId, 1, 0x8000, ...identity, 0, 0));
      }
      case 0xe9:
        if (scenario === 'lost') return rx.close();
        if (scenario === 'unplug') window.trial.unplug(); // A late reply must never restore the selection.
        if (scenario === 'native-unplug-uart') {
          serial.dispatchEvent(Object.assign(new Event('disconnect'), { port: nativePort }));
        }
        return scenario === 'blank' || (chip && chip[tableAddress] !== 0xaa) ? reply() : reply(words(tableAddress));
      case 0xe5: case 0xe6: case 0xe7: {
        const body = commandBody(frame, true);
        const offset = new DataView(body.buffer).getUint32(0, true);
        const { image: targetImage, start } = storage(offset);
        if (!started || !targetImage || offset % 4096 || start < 0 || start + 4096 > targetImage.length) {
          throw Error('Invalid sector');
        }
        window.trial.mutations.push([op, offset]);
        const sector = targetImage.subarray(start, start + 4096);
        if (op === 0xe5) {
          if (body.length !== 4) throw Error('Unexpected erase length');
          sector.fill(0xff);
          if (scenario === 'flash-unplug') {
            window.trial.unplug();
            return rx.close(); // Lost the acknowledgment. The erase must never be repeated.
          }
          if ((scenario === 'flash-stop' || scenario === 'flash-program-uart') && window.trial.mutations.length === 1) {
            window.trial.resume = () => reply();
            return;
          }
        } else {
          if (sector.some(b => b !== 0xff)) throw Error('Programming without erase');
          const data = op === 0xe6 ? body.subarray(4) : expandSector(body.subarray(4));
          if (data.length !== sector.length) throw Error('Invalid program length');
          sector.set(data);
          if (scenario === 'flash-corrupt') sector[17] ^= 1; // ACK succeeds but verification must fail.
        }
        return reply();
      }
      case 0xeb: {
        const [offset, length] = flashRange(frame);
        const partition = volumesByOffset.find(p => p.offset === offset && p.image.length === length);
        if (!started || !partition) throw Error('Unexpected IS_ERASED range');
        window.trial.erasedChecks.push([offset, length]);
        const result = Uint8Array.of(partition.image.every(byte => byte === 0xff) ? 1 : 0);
        if (scenario === 'erased-mxic-usb') {
          window.trial.resume = () => reply(result);
          return;
        }
        return reply(result);
      }
      case 0xe8:
        if (!flash) throw Error('Unexpected FLASH_MD5');
        window.trial.hashes.push(flashRange(frame));
        // MD5 accepts an abort signal while waiting for the single digest reply.
        if (scenario === 'flash-pause-uart' && window.trial.hashes.length === 1) return;
        if (scenario === 'flash-blank') {
          window.trial.resume = () => reply(Uint8Array.from(flash.digest));
          return;
        }
        return reply(Uint8Array.from(flash.digest));
      case 0xed:
      case 0xe3: {
        if (op === 0xed && (!started || ![0, 5, 9, 13, 16].includes(chipId))) throw Error('Unexpected READ_CHECKED');
        const data = readFlash(frame);
        const address = window.trial.reads.at(-1)?.[0];
        // CRC covers both little-endian request words followed by the original bytes.
        const checksum = op === 0xed ? crc(Uint8Array.of(...commandBody(frame), ...data), -1) : 0;
        if (op === 0xed && scenario.startsWith('flash-bad-crc') && address === 0) data[0] ^= 1;
        // Corrupt only the tail of the first settings download, after calculating the reply CRC.
        if (op === 0xed && scenario.startsWith('flash-transient-crc') && window.trial.opens === 2 && address === 0xdc00) data[0] ^= 1;
        // Damage a reply after the first complete pass and the first valid packet of the second.
        if (op === 0xed && scenario === 'flash-second-pass-crc-uart' && passes === 2 && address === 3072) data[0] ^= 1;
        const respond = () => reply(data, checksum);
        if (heldReads) {
          if (op !== 0xed || heldReads.length !== 1) throw Error('Exceeded checked read window');
          heldReads.push(respond);
          return;
        }
        // Hold the table on Connect and the selected volume when its tab opens so the test can check both locks.
        const baudPause = scenario === 'lfs-baud-uart' && (
          (window.trial.opens === 1 && address === 0xc000) ||
          (window.trial.opens === 2 && address === 0x321000)
        );
        // Pause before the first byte and again after one complete 4 KiB block.
        const filesystemPause = scenario.endsWith('-pause') && window.trial.opens === 2 &&
          (address === 0x320000 || address === 0x321000);
        const flashPause = window.trial.opens === 2 && (
          (scenario === 'flash-uart' && address === 0xc000) || // Preparing the download, before data progress.
          (scenario === 'flash-pause-uart' && address === 0xd000) ||
          (scenario === 'flash-blank' && window.trial.reads.length === 2)
        );
        const holdSelection = address !== undefined && address === window.trial.pauseAt;
        if (holdSelection) delete window.trial.pauseAt;
        if (holdSelection || flashPause || baudPause || filesystemPause || (scenario === 'nvs-pause' && address === 0x312000) ||
          (scenario === 'lfs-v21' && window.trial.opens === 3 && address === 0x320000) ||
          (scenario === 'lfs-cancel-refresh' && window.trial.opens === 3 && address === 0x328000)) {
          if (op === 0xed) {
            // A second request can arrive while the first response is held.
            // Keep both replies in wire order and retire them on close.
            const queued = [respond];
            heldReads = queued;
            window.trial.resume = () => {
              if (heldReads !== queued) return;
              heldReads = undefined;
              for (const sendReply of queued) sendReply();
            };
          } else window.trial.resume = respond;
          return;
        }
        if (scenario === 'pause-apps' && window.trial.opens === 2 && data.length === 176) {
          window.trial.resume = () => reply(data);
          return;
        }
        return respond();
      }
      default: throw Error('Unexpected command ' + op);
    }
  }

  // Both ports reach the same chip, but Web Serial gives each interface its own identity and streams.
  const nativePort = {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    getInfo: () => ({ usbVendorId: 0x303a, usbProductId: 0x1001 }),
    setSignals({ dataTerminalReady, requestToSend }: { dataTerminalReady?: boolean; requestToSend?: boolean }) {
      window.trial.signals.push([Boolean(dataTerminalReady), Boolean(requestToSend)]);
      if (changePending || recheck?.length) throw Error('Unexpected reset during UART rate change');
      if (scenario === 'classic-download-uart' && started && !dataTerminalReady && !requestToSend) {
        rx.enqueue(encoder.encode('ets Jul 29 2019 12:21:46\r\n\r\nrst:0x1 (POWERON_RESET),boot:0x3 '));
        rx.enqueue(encoder.encode('(DOWNLOAD_BOOT(UART0/UART1/SDIO_REI_REO_V2))\r\nwaiting for download\r\n'));
      }
      if (resetBanner && started && !dataTerminalReady && !requestToSend) {
        for (const chunk of resetBanner) rx.enqueue(encoder.encode(chunk));
      }
      if (!scenario.startsWith('monitor-')) return;
      // A download sequence asserts DTR. A standalone RTS pulse boots the application.
      if (dataTerminalReady) downloadMode = true;
      if (downloadMode) return;
      if (requestToSend) resetAsserted = true;
      else if (resetAsserted && requestToSend === false) {
        resetAsserted = false;
        monitoring = true;
        // Deliver the boot banner immediately, splitting ANSI and a multibyte character across reads.
        const boot = ++window.trial.monitorResets;
        rx.enqueue(encoder.encode('\x1b[3'));
        rx.enqueue(encoder.encode('2mBoot ' + boot + ' '));
        rx.enqueue(Uint8Array.of(0xe2));
        rx.enqueue(Uint8Array.of(0x98, 0x83));
        rx.enqueue(encoder.encode('\x1b[0m <b>raw</b>\r\n'));
      }
    },
    open({ baudRate }: { baudRate: number }) {
      const attempt = window.trial.baudRates.push(baudRate);
      if ((scenario === 'monitor-connect-busy' && attempt === 1) || (scenario === 'monitor-busy' && attempt === 2)) {
        throw new DOMException('Port in use', 'NetworkError');
      }
      if (scenario === 'native-open-error-uart' && attempt === 2) {
        throw new DOMException('Failed to open serial port.', 'NetworkError');
      }
      const info = this.getInfo();
      const supported = bridge ? [115200, bridge.transferRate ?? 921600]
        : info.usbProductId === 0x7523 && !scenario.startsWith('monitor-') ? [115200, 460800]
        : info.usbVendorId === 0x1a86 || info.usbVendorId === 0x10c4 ? [115200, 460800, 921600, 1500000, 2000000] : [115200];
      if (!supported.includes(baudRate) || this.readable || this.writable) throw Error('Unexpected open at ' + baudRate);
      if (changePending) {
        if (baudRate !== transferRate) throw Error('Host speed differs from CHANGE_BAUDRATE');
        changePending = false;
        // ESP8266 already runs the stub, rechecking its MAC and flash ID instead.
        recheck = esp8266() ? undefined : chipId !== 0 ? ['security', macBase(), macBase() + 4]
          : [0x40001000, 0x3ff5a000, 0x3ff5a018, 0x3ff5a000, 0x3ff5a018, 0x3ff5a004, 0x3ff5a008];
      } else {
        if (transferRate && baudRate !== 115200 && !scenario.startsWith('monitor-')) throw Error('Expected ROM rate');
        window.trial.opens++;
        if (scenario === 'flash-chip-swap' && window.trial.opens === 3) window.trial.swapChip();
        started = false;
        downloadMode = resetAsserted = monitoring = false;
      }
      this.readable = new ReadableStream({
        start(controller) { rx = controller; },
        cancel: () => {
          // Web Serial can expose a fresh readable stream after the inspector releases its reader.
          if (resetBanner || scenario === 'classic-download-uart') {
            this.readable = new ReadableStream({ start(controller) { rx = controller; } });
          }
        },
      });
      this.writable = new WritableStream({ write });
    },
    close() {
      if (failedStream?.locked || this.readable?.locked || this.writable?.locked) throw Error('Port still locked');
      if (heldReads) {
        heldReads = undefined;
        delete window.trial.resume;
      }
      window.trial.closedRates.push(window.trial.baudRates.at(-1)!);
      if (!changePending) window.trial.closes++;
      this.readable = this.writable = null;
      if (scenario === 'monitor-close-failed' && window.trial.closes === 2) {
        throw new DOMException('Driver rejected close', 'NetworkError');
      }
    },
  };
  const cp2102 = scenario.startsWith('cp2102-') || scenario === 'flash-esp8266-uart';
  const ch340 = !cp2102 && target === 'ESP32' && !scenario.startsWith('classic-ch343-');
  const transferRate = bridge ? bridge.transferRate : cp2102 ? 921600 : ch340 ? 460800 : undefined;
  const uartInfo = bridge?.info ?? (cp2102
    ? { usbVendorId: 0x10c4, usbProductId: 0xea60 }
    : { usbVendorId: 0x1a86, usbProductId: ch340 ? 0x7523 : 0x55d3 });
  const uartPort = { ...nativePort, getInfo: () => uartInfo };
  let port = bridge || target === 'ESP32' || scenario === 'uart' || scenario.endsWith('-uart') ? uartPort : nativePort;
  const serial = Object.assign(new EventTarget(), {
    async requestPort() {
      window.trial.requests++;
      return port;
    },
  });
  Object.defineProperty(navigator, 'serial', { value: serial });
  window.trial = {
    commands: [], reads: [], hashes: [], mutations: [], registers: [], requests: 0, baudRates: [], closedRates: [], opens: 0, closes: 0,
    uploads: [], classicReads: [], signals: [], erasedChecks: [],
    volumeImage() {
      let binary = '';
      for (let pos = 0; pos < volume.length; pos += 4096) {
        binary += String.fromCharCode(...volume.subarray(pos, pos + 4096));
      }
      return btoa(binary);
    },
    changeVolumeTail() { volume[volume.length - 1] ^= 1; },
    swapChip() { chipId = chipId === 13 && scenario.startsWith('flash-') ? 16 : chipId === 0 || riscvEntry() !== undefined ? 9 : 16; },
    selectPort(transport) { port = transport === 'uart' ? uartPort : nativePort; },
    monitorTx: [], monitorResets: 0,
    emitText: text => rx.enqueue(encoder.encode(text)),
    endStream: () => rx.close(),
    unplug: () => serial.dispatchEvent(Object.assign(new Event('disconnect'), { port })),
    replug: () => serial.dispatchEvent(Object.assign(new Event('connect'), { port })),
  };
}

async function connect(page: Page, scenario: Scenario, baudRate?: number, target: TrialChip = 'ESP32-S3', overrides: SerialOverrides = {}) {
  const forbidden: string[] = [];
  page.on('request', request => {
    if (/firmware-(?:(?:esp8266|esp32|h2|c3|c6)-)?writer|\/(?:(?:esp8266|esp32|h2|c3|c6)-)?programmer\.ts|tasmota-webserial-esptool|services\/esptoolClient\.ts|third-party\/esp32s3/.test(request.url())) {
      forbidden.push(request.url());
    }
  });
  // Use checked-in filesystem fixtures without exposing them through the Vite server.
  const fixtures = '../../../ESPStub/client/tests/fixtures/';
  const v21 = '../../src/tests/fixtures/fs-images/littlefs/littlefs_v2_1.bin';
  const image = scenario === 'lfs-v21' ? v21 : fixtures + (scenario === 'lfs-split' ? 'littlefs/split.bin' : 'littlefs/demo.bin');
  const paths = scenario.startsWith('lfs-') ? [image, fixtures + 'littlefs/empty.bin']
    : scenario === 'spi-format' || scenario === 'spi-uart' ? [fixtures + 'fatfs/demo.bin', fixtures + 'fatfs/empty.bin']
    : scenario.startsWith('fat-') ? [
      fixtures + (scenario === 'fat-uart' ? 'fatfs/wl.bin' : 'fatfs/demo.bin'),
      fixtures + 'fatfs/empty.bin', fixtures + 'littlefs/demo.bin', v21,
    ] : undefined;
  const volumes = paths?.map(path => readFileSync(new URL(path, import.meta.url), 'base64'));
  let flash: FlashFixture | undefined;
  if (scenario.startsWith('flash-')) {
    const blank = scenario === 'flash-blank';
    const image = flashImage(blank);
    const range = scenario === 'flash-32-uart' ? Buffer.from([0x5a, 0xa5])
      : blank ? image.subarray(0x1f0db) : image.subarray(0xd000, 0xe000);
    flash = { image: image.toString('base64'), digest: [...createHash('md5').update(range).digest()] };
  }
  await page.addInitScript(installSerial, { scenario, target, volumes, flash, ...overrides });
  await page.goto('/');
  if (baudRate !== undefined) {
    await expect(page.getByTestId('baud-select')).toContainText('921600');
    await selectBaud(page, baudRate);
  }
  await page.getByTestId('connect-btn').click();
  return forbidden;
}

async function selectBaud(page: Page, rate: number, options = [115200, 460800, 921600, 1500000, 2000000]) {
  const selector = page.getByTestId('baud-select');
  await expect(selector.locator('.v-field')).not.toHaveClass(/v-field--disabled/);
  await selector.click();
  const rates = page.getByRole('listbox', { name: /^(Next UART )?Baud rate$/i });
  await expect(rates.getByRole('option')).toHaveText(options.map(String));
  await rates.getByRole('option', { name: String(rate), exact: true }).click();
  await expect(selector).toContainText(String(rate));
}

async function openApps(page: Page) {
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
  await page.getByText('Apps', { exact: true }).click();
}

for (const transport of ['usb', 'uart'] as const) {
  test('shows read-only ' + transport + ' inspection after releasing the port', async ({ page }) => {
    const forbidden = await connect(page, transport, transport === 'usb' ? 1500000 : undefined);
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText('ESP32-S3');
    const baud = page.getByTestId('baud-select');
    const connection = summary.locator('.detail-card__item').filter({
      has: page.getByText(transport === 'usb' ? 'Interface' : 'Connection Baud', { exact: true }),
    });
    await expect(connection.locator('.detail-card__item-value'))
      .toHaveText(transport === 'usb' ? 'USB Serial/JTAG' : '921,600 bps');
    await expect(baud).toContainText(transport === 'usb' ? '1500000' : '921600');
    if (transport === 'usb') {
      await expect(summary).not.toContainText('Connection Baud');
      await expect(baud).toContainText('UART baud rate');
    }
    await expect(baud.locator('.v-field')).not.toHaveClass(/v-field--disabled/);
    await expect(summary).toContainText(/aa:bb:cc:dd:ee:ff/i);
    await expect(summary).toContainText('Secure Boot');
    await expect(summary).toContainText(/0x164068/i);
    await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
    await expect(page.locator('.app-drawer__list-item').filter({ hasText: 'Flash Tools' }))
      .not.toHaveClass(/v-list-item--disabled/);
    await page.getByText('Partitions', { exact: true }).click();
    await expect(page.getByRole('row', { name: /Partition Table/ })).toContainText('0xC000');
    await expect(page.getByRole('row', { name: /trial_factory/ })).toContainText('0x10000');
    await page.getByText('Session Log', { exact: true }).click();
    await expect(page.locator('.log-output')).toContainText('Port released.');
    await expect(page.locator('.log-output')).not.toContainText('Ready to flash');
    const { opens, closes, commands, baudRates } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([1, 1]);
    expect(baudRates).toEqual([transport === 'usb' ? 115200 : 921600]);
    expect(commands.slice(0, 5)).toEqual([8, 0x14, 10, 10, 13]);
    expect(commands.slice(-4)).toEqual([6, 0xe2, 0xe9, 0xe3]);
    expect(commands).toContain(7);
    expect(commands.slice(5, -4).every(op => op === 5 || op === 7)).toBe(true);
    expect(forbidden).toEqual([]);
    if (transport === 'usb') await page.getByTestId('disconnect-btn').click();
    else await page.evaluate(() => window.trial.unplug());
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.getByTestId('device-summary')).toHaveCount(0);
    await expect(page.getByTestId('connection-recovery')).toHaveCount(0);
    expect(await page.evaluate(() => window.trial.closes)).toBe(1);
    await expect(baud.locator('.v-field')).not.toHaveClass(/v-field--disabled/);
    await expect(baud).not.toContainText('UART baud rate');
    await expect(baud).toContainText(transport === 'usb' ? '1500000' : '921600');
  });

  test('reads Apps and OTA once on demand over ' + transport, async ({ page }) => {
    const forbidden = await connect(page, transport);
    await openApps(page);
    const cards = page.locator('.apps-tab__card');
    await expect(cards).toHaveCount(3);
    await expect(cards.filter({ hasText: 'trial_factory' })).toContainText('Empty');
    await expect(cards.filter({ hasText: 'trial_a' })).toContainText('Beacon');
    const selected = cards.filter({ hasText: 'trial_b' });
    await expect(selected).toContainText('ota_1');
    await expect(selected).toContainText('OTA selected');
    await expect(cards.filter({ hasText: 'OTA selected' })).toHaveCount(1);
    await expect(page.locator('.apps-tab')).toContainText('OTA selection: ota_1 (sequence 2)');
    for (const text of ['Weather station', '1.4.7', 'Jan 15 2026 09:31:12', 'v5.4.0', '0x40381234']) {
      await expect(selected).toContainText(text);
    }
    await expect(selected.getByText('3', { exact: true })).toBeVisible();
    await page.getByText('Partitions', { exact: true }).click();
    await expect(page.getByRole('row', { name: /trial_b/ })).toContainText('0x210000');
    await page.getByText('Apps', { exact: true }).click();
    await expect(selected).toBeVisible();

    const { requests, opens, closes, commands, reads, baudRates } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 2, 2]);
    expect(baudRates).toEqual(transport === 'usb' ? [115200, 115200] : [921600, 921600]);
    expect(commands.filter(op => op === 6)).toHaveLength(2); // One upload per session.
    expect(commands.filter(op => op === 0xe9)).toHaveLength(1); // Reuse the discovered table offset.
    expect(reads).toEqual([
      [0xc000, 3072], [0xc000, 3072],
      [0x10000, 176], [0x110000, 176], [0x210000, 176],
      [0xd000, 32], [0xe000, 32],
    ]);
    expect(forbidden).toEqual([]);
  });
}

test('changes the UART preference while connected over USB and uses it on the next UART connection', async ({ page }) => {
  const forbidden = await connect(page, 'usb');
  const summary = page.getByTestId('device-summary');
  await expect(summary).toContainText('USB Serial/JTAG');
  await selectBaud(page, 460800);
  await expect(summary).toContainText('USB Serial/JTAG');
  await expect(summary).not.toContainText('Connection Baud');
  expect(await page.evaluate(() => window.trial.baudRates)).toEqual([115200]);

  await openApps(page);
  await expect(page.locator('.apps-tab__card')).toHaveCount(3);
  await page.getByTestId('disconnect-btn').click();
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await page.evaluate(() => window.trial.selectPort('uart'));
  await page.getByTestId('connect-btn').click();
  await expect(summary).toContainText('460,800 bps');
  await selectBaud(page, 2000000);
  await expect(summary).toContainText('2,000,000 bps');
  await openApps(page);
  await expect(page.locator('.apps-tab__card')).toHaveCount(3);
  const { requests, opens, closes, baudRates } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([2, 4, 4]);
  expect(baudRates).toEqual([115200, 115200, 460800, 2000000]);
  expect(forbidden).toEqual([]);
});

const classicSecurity = [0x40001000, 0x3ff5a000, 0x3ff5a018, 0x3ff5a000, 0x3ff5a018];
const classicIdentity = [...classicSecurity, 0x3ff5a004, 0x3ff5a008];
const classicDiscovery = [...classicIdentity, 0x3ff40014, 0x3ff5a00c, 0x3ff5a010];
const ch340Rates = [115200, 460800];
const ch340Entry = [[false, true], [true, false], [false, false]];
const ch340Reset = [[false, true], [false, false]];

function ch340Handshake(discover: boolean) {
  const before = discover ? [0x14, ...classicDiscovery.map(() => 10)] : classicIdentity.map(() => 10);
  return [8, ...before, 0x0f, ...classicIdentity.map(() => 10), 13];
}

function checkCh340Discovery(trial: Window['trial'], mode: 'automatic' | 'guided' = 'automatic') {
  const { requests, opens, closes, commands, baudRates, closedRates, signals, classicReads, uploads } = trial;
  const retained = mode !== 'automatic';
  expect([requests, opens, closes]).toEqual([1, 1, retained ? 0 : 1]);
  expect(baudRates).toEqual(ch340Rates);
  expect(closedRates).toEqual(retained ? [115200] : baudRates);
  expect(signals).toEqual([
    ...(mode === 'guided' ? ch340Entry : []), ...ch340Entry, ...(retained ? [] : ch340Reset),
  ]);
  expect(classicReads).toEqual([...classicDiscovery, ...classicIdentity]);
  const handshake = [...(mode === 'guided' ? unansweredSync : []), ...ch340Handshake(true)];
  expect(commands.slice(0, handshake.length)).toEqual(handshake);
  expect(commands.slice(-4)).toEqual([6, 0xe2, 0xe9, 0xe3]);
  expect(uploads).toEqual(esp32UartFirmware.segments.map(segment => [...segment.data]));
}

test('detects classic ESP32 on CH340 from repeated SYNC rejections and a matching ROM signature', async ({ page }) => {
  const forbidden = await connect(page, 'uart', 2000000, 'ESP32');
  const summary = page.getByTestId('device-summary');
  await expect(summary).toContainText('ESP32-D0WDQ6-V3 (revision v3.1)');
  await expect(page.getByTestId('baud-select')).toContainText('460800');
  await expect(summary).toContainText('40 MHz');
  await expect(summary).toContainText('460,800 bps');
  await expect(summary).toContainText(/aa:bb:cc:dd:ee:ff/i);
  await expect(summary).toContainText('Secure Boot');
  await expect(summary).not.toContainText(/ESP32-S3|ESP32-H2|ESP32-C3|ESP32-C6|USB Serial\/JTAG/);
  await expect(page.getByTestId('connection-status')).toContainText('ESP32');
  await page.getByText('Partitions', { exact: true }).click();
  await expect(page.getByRole('row', { name: /Partition Table/ })).toContainText('0xC000');
  await expect(page.getByRole('row', { name: /trial_factory/ })).toContainText('0x10000');
  checkCh340Discovery(await page.evaluate(() => window.trial));
  await page.evaluate(() => window.trial.unplug());
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect(page.getByTestId('baud-select')).toContainText('2000000');
  expect(forbidden).toEqual([]);
});

for (const scenario of ['classic-baud-rejected-uart', 'classic-baud-mismatch-uart'] as const) {
  test('stops before SPI attach on ' + scenario, async ({ page }) => {
    const forbidden = await connect(page, scenario, undefined, 'ESP32');
    await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(1);
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    const { baudRates, closedRates, commands, uploads, requests } = await page.evaluate(() => window.trial);
    const rejected = scenario === 'classic-baud-rejected-uart';
    expect(requests).toBe(1);
    expect(baudRates).toEqual(rejected ? [115200] : ch340Rates);
    expect(closedRates).toEqual(baudRates);
    const handshake = ch340Handshake(true);
    expect(commands).toEqual(handshake.slice(0, rejected ? handshake.indexOf(0x0f) + 1 : -1));
    expect(uploads).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

// Exercise every UART entry in the production catalog through the real Web Serial adapter.
// Espressif's USB Bridge forwards UART, unlike its native USB Serial/JTAG or CDC devices.
const bridgeCases: [string, BridgeFixture][] = [];
for (const [vid, { products }] of Object.entries(USB_BRIDGE_CAPABILITIES)) {
  for (const [pid, { name }] of Object.entries(products)) {
    const info = { usbVendorId: Number(vid), usbProductId: Number(pid) };
    if (info.usbVendorId === 0x303a && info.usbProductId !== 0x1002) continue;
    const transferRate = name === 'CH343' ? undefined : name === 'CH340' ? 460800 : 921600;
    bridgeCases.push([name + ' ' + info.usbProductId.toString(16), { info, transferRate }]);
  }
}
bridgeCases.push(
  ['unknown vendor', { info: { usbVendorId: 0x1234, usbProductId: 0x7523 }, transferRate: 921600 }],
  ['unknown product', { info: { usbVendorId: 0x1a86, usbProductId: 0x1234 }, transferRate: 921600 }],
  ['no USB IDs', { info: {}, transferRate: 921600 }],
);

for (const [name, bridge] of bridgeCases) {
  test('UART bridge ' + name + ' identifies the S3 and reads Apps at the negotiated rate', async ({ page }) => {
    const forbidden = await connect(page, 'uart', undefined, 'ESP32-S3', { bridge });
    const rates = bridge.transferRate ? [115200, bridge.transferRate] : [921600];
    await expect(page.getByTestId('baud-select')).toContainText(String(rates.at(-1)));
    await openApps(page);
    await expect(page.locator('.apps-tab')).toContainText('OTA selection: ota_1 (sequence 2)');
    const { requests, opens, closes, baudRates, closedRates, commands, uploads } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 2, 2]);
    expect(baudRates).toEqual([...rates, ...rates]);
    expect(closedRates).toEqual(baudRates);
    const handshake = [8, 0x14, 10, 10, ...(bridge.transferRate ? [0x0f, 0x14, 10, 10] : []), 13];
    expect(commands.slice(0, handshake.length)).toEqual(handshake);
    const segments = s3UartFirmware.segments.map(segment => [...segment.data]);
    expect(uploads).toEqual([...segments, ...segments]);
    expect(forbidden).toEqual([]);
  });
}

for (const [name, info, expected] of [
  ['rejects unknown ROM chips before changing speed', { usbVendorId: 0x1234, usbProductId: 0x55d3 }, [8, 0x14]],
  ['excludes native Espressif USB CDC before opening', { usbVendorId: 0x303a, usbProductId: 0x0002 }, []],
] as const) {
  test('UART bridge fallback ' + name, async ({ page }) => {
    const forbidden = await connect(page, 'wrong-chip', undefined, 'ESP32-S3', { bridge: { info, transferRate: 921600 } });
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('connect-btn')).toBeEnabled();
    const { requests, baudRates, closedRates, commands, uploads } = await page.evaluate(() => window.trial);
    expect(requests).toBe(1);
    expect(baudRates).toEqual(expected.length ? [115200] : []);
    expect(closedRates).toEqual(baudRates);
    expect(commands).toEqual(expected);
    expect(uploads).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

for (const target of ['ESP32-S3', 'ESP8266'] as const) {
  test('CH9102 verifies ' + target + ' at 2000000 baud after entering ROM at 115200', async ({ page }) => {
    const bridge = { info: { usbVendorId: 0x1a86, usbProductId: 0x55d4 }, transferRate: 2000000 };
    const forbidden = await connect(page, 'uart', 2000000, target, { bridge });
    await expect(page.getByTestId('device-summary')).toContainText('2,000,000 bps');
    const { commands, baudRates, closedRates, mutations } = await page.evaluate(() => window.trial);
    expect(baudRates).toEqual([115200, 2000000]);
    expect(closedRates).toEqual(baudRates);
    const change = commands.indexOf(0x0f);
    expect(change).toBeGreaterThan(0);
    if (target === 'ESP8266') {
      expect(commands.slice(change - 1, change + 3)).toEqual([0xe2, 0x0f, 0xec, 0xe2]);
    } else {
      expect(commands.slice(change, change + 5)).toEqual([0x0f, 0x14, 10, 10, 13]);
    }
    expect(mutations).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

const cp2102Rates = [115200, 921600];
for (const embedded of [false, true]) {
  test('ESP8266 UART identifies ' + (embedded ? 'ESP8285 at 40 MHz' : 'ESP8266EX at 26 MHz') + ' without ESP32 probes', async ({ page }) => {
    const forbidden = await connect(page, embedded ? 'cp2102-esp8285-uart' : 'cp2102-uart',
      embedded ? 115200 : undefined, 'ESP8266', { jedec: embedded ? 0x144085 : 0x162085 });
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText(embedded ? 'ESP8285' : 'ESP8266EX');
    await expect(summary.getByTestId('quick-partitions')).toHaveCount(0);
    await expect(summary.getByTestId('quick-flash')).toBeEnabled();
    await expect(summary).toContainText(embedded ? '40 MHz' : '26 MHz');
    await expect(summary).toContainText(embedded ? '1MB' : '4MB');
    await expect(summary).toContainText(/aa:bb:cc:dd:ee:ff/i);
    await expect(summary).not.toContainText(/Secure Boot|Flash Encryption|ESP32/);
    for (const name of ['Partitions', 'Apps', 'NVS Inspector', 'LittleFS', 'SPIFFS', 'FATFS']) {
      await expect(page.locator('.app-drawer__list-item').filter({ hasText: name })).toHaveClass(/v-list-item--disabled/);
    }
    await page.getByText('Session Log', { exact: true }).click();
    await expect(page.locator('.log-output')).toContainText('Skipping ESP-IDF partition discovery');
    const { opens, closes, commands, reads, uploads, baudRates, closedRates } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([1, 1]);
    expect(baudRates).toEqual(embedded ? [115200] : cp2102Rates);
    expect(closedRates).toEqual(baudRates);
    expect(commands.filter(op => op !== 5 && op !== 7)).toEqual([
      8, 10, 10, 10, 10, 2, 6, 0xe2, ...(embedded ? [] : [0x0f, 0xec, 0xe2]),
    ]);
    expect(uploads).toEqual(esp8266UartFirmware.segments.map(segment => [...segment.data]));
    expect(reads).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

for (const rate of [115200, 921600]) {
  test('ESP8266 CP2102 recovers from a framing error at 115200 SYNC before transfer at ' + rate, async ({ page }) => {
    const forbidden = await connect(page, 'cp2102-esp8266-framing-uart',
      rate === 115200 ? rate : undefined, 'ESP8266', { jedec: 0x162085 });
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText('ESP8266EX');
    await expect(summary).toContainText('26 MHz');
    await expect(summary).toContainText(/aa:bb:cc:dd:ee:ff/i);
    await page.getByText('Session Log', { exact: true }).click();
    const log = page.locator('.log-output');
    await expect(log).toContainText('USB 10c4:ea60');
    await expect(log).toContainText(`UART sync 115200 bps, transfer ${rate} bps`);
    await expect(log).toContainText('UART SYNC attempt 1/5: FramingError. Replaced the Web Serial reader.');
    await expect(log).toContainText('ROM SYNC succeeded on attempt 2/5 (2 status bytes).');
    await expect(log).toContainText('ESPStub ESP8266EX');
    await expect(log).not.toContainText(/Waiting for manual bootloader entry|private boot banner|aa:bb:cc:dd:ee:ff|aabbcc|ffeedd/i);
    const { requests, opens, closes, baudRates, closedRates, signals, commands, uploads, reads } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 1, 1]);
    expect(baudRates).toEqual(rate === 115200 ? [rate] : cp2102Rates);
    expect(closedRates).toEqual(baudRates);
    expect(signals).toEqual([...ch340Entry, ...ch340Reset]);
    expect(commands.filter(op => op !== 5 && op !== 7)).toEqual([
      8, 8, 10, 10, 10, 10, 2, 6, 0xe2, ...(rate === 115200 ? [] : [0x0f, 0xec, 0xe2]),
    ]);
    expect(uploads).toEqual(esp8266UartFirmware.segments.map(segment => [...segment.data]));
    expect(reads).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

test('ESP8266 CP2102 stops on a framing error after SYNC without repeating the upload', async ({ page }) => {
  const forbidden = await connect(page, 'cp2102-esp8266-framing-after-sync-uart', undefined, 'ESP8266');
  const dialog = page.getByRole('dialog').filter({ hasText: 'Processing Error' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/framing error/i);
  await expect(page.getByTestId('device-summary')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Got it' }).click();
  await page.getByText('Session Log', { exact: true }).click();
  const log = page.locator('.log-output');
  await expect(log).toContainText('0xec GET_MAC');
  await expect(log).toContainText('FramingError');
  await expect(log).not.toContainText(/Replaced the Web Serial reader|private boot banner|aa:bb:cc:dd:ee:ff|aabbcc|ffeedd/i);
  const { commands, closedRates, reads, uploads } = await page.evaluate(() => window.trial);
  expect(commands.filter(op => op !== 5 && op !== 7)).toEqual([8, 10, 10, 10, 10, 2, 6, 0xe2, 0x0f, 0xec]);
  expect(closedRates).toEqual(cp2102Rates);
  expect(uploads).toEqual(esp8266UartFirmware.segments.map(segment => [...segment.data]));
  expect(reads).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('ESP8266 UART rejects a different MAC after Web Serial reopens', async ({ page }) => {
  const forbidden = await connect(page, 'cp2102-esp8266-mac-uart', undefined, 'ESP8266');
  await expect(page.getByRole('dialog').filter({ hasText: 'Board changed' })).toBeVisible();
  await expect(page.getByTestId('device-summary')).toHaveCount(0);
  const { commands, closedRates, reads } = await page.evaluate(() => window.trial);
  expect(commands.at(-1)).toBe(0xec);
  expect(closedRates).toEqual(cp2102Rates);
  expect(reads).toEqual([]);
  expect(forbidden).toEqual([]);
});

for (const target of ['ESP32', 'ESP32-S3'] as const) {
  test('detects ' + target + ' from the ROM behind a CP2102 and reads Apps after automatic reset', async ({ page }) => {
    const classic = target === 'ESP32';
    const forbidden = await connect(page, 'cp2102-uart', classic ? 1500000 : undefined, target);
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText(classic ? 'ESP32-D0WDQ6-V3' : 'ESP32-S3');
    await expect(summary).toContainText('921,600 bps');
    await expect(page.getByTestId('baud-select')).toContainText('921600');
    const connected = await page.evaluate(() => window.trial);
    const image = classic ? esp32UartFirmware : s3UartFirmware;
    const segments = image.segments.map(segment => [...segment.data]);
    expect(connected.uploads).toEqual(segments);
    expect(connected.baudRates).toEqual(cp2102Rates);
    expect(connected.closedRates).toEqual(cp2102Rates);
    expect(connected.classicReads).toEqual(classic ? [...classicDiscovery, ...classicIdentity] : []);
    const s3Handshake = [8, 0x14, 10, 10, 0x0f, 0x14, 10, 10, 13];
    const handshake = classic ? ch340Handshake(true) : s3Handshake;
    expect(connected.commands.slice(0, handshake.length)).toEqual(handshake);
    expect(connected.signals).toEqual([...ch340Entry, ...ch340Reset]);
    await page.getByText('Apps', { exact: true }).click();
    await expect(page.locator('.apps-tab')).toContainText('OTA selection: ota_1 (sequence 2)');
    const apps = await page.evaluate(() => window.trial);
    expect([apps.requests, apps.opens, apps.closes]).toEqual([1, 2, 2]);
    expect(apps.baudRates).toEqual([...cp2102Rates, ...cp2102Rates]);
    expect(apps.closedRates).toEqual(apps.baudRates);
    expect(apps.signals).toEqual([...connected.signals, ...connected.signals]);
    expect(apps.uploads).toEqual([...segments, ...segments]);
    expect(apps.classicReads.slice(connected.classicReads.length))
      .toEqual(classic ? [...classicIdentity, ...classicIdentity] : []);
    expect(apps.commands.slice(connected.commands.length).filter(op => op !== 5 && op !== 7)).toEqual([
      ...(classic ? ch340Handshake(false) : s3Handshake), 6, 0xe2, ...Array(6).fill(0xe3),
    ]);
    await page.getByTestId('disconnect-btn').click();
    await expect(page.getByTestId('connect-btn')).toBeEnabled();
    await expect(page.getByTestId('baud-select')).toContainText(classic ? '1500000' : '921600');
    expect(forbidden).toEqual([]);
  });
}

test('keeps the selected UART rate for classic ESP32 on CH343', async ({ page }) => {
  const forbidden = await connect(page, 'classic-ch343-uart', undefined, 'ESP32');
  const summary = page.getByTestId('device-summary');
  await expect(summary).toContainText('ESP32-D0WDQ6-V3 (revision v3.1)');
  await expect(summary).toContainText('921,600 bps');
  await selectBaud(page, 1500000);
  await page.getByText('Apps', { exact: true }).click();
  await expect(page.locator('.apps-tab')).toContainText('OTA selection: ota_1 (sequence 2)');
  const { commands, baudRates, opens, closes } = await page.evaluate(() => window.trial);
  expect([opens, closes]).toEqual([2, 2]);
  expect(baudRates).toEqual([921600, 1500000]);
  expect(commands.filter(op => op === 0x14)).toHaveLength(1);
  expect(forbidden).toEqual([]);
});

for (const [scenario, expected] of [
  ['classic-zero-uart', []], // A modern GET_SECURITY_INFO reply with ID zero proves nothing.
  ['classic-magic-uart', classicSecurity.slice(0, 1)],
  ['classic-unstable-uart', classicSecurity.slice(0, 4)],
  ['classic-encrypted-uart', classicSecurity],
] as const) {
  test('blocks classic ESP32 before upload on ' + scenario, async ({ page }) => {
    const forbidden = await connect(page, scenario, undefined, 'ESP32');
    await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(1);
    await expect(page.getByRole('dialog').filter({ hasText: 'Processing Error' })).toBeVisible();
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.getByTestId('device-summary')).toHaveCount(0);
    const { commands, classicReads, uploads, opens, closes } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([1, 1]);
    expect(classicReads).toEqual(expected);
    expect(commands).toEqual([8, 0x14, ...expected.map(() => 10)]);
    expect(uploads).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

const unansweredSync = [8, 8, 8, 8, 8];

function resetPrompt(page: Page) {
  return page.getByRole('dialog').filter({ hasText: /\bBOOT\b/ }).filter({ hasText: /\bRESET\b/ });
}

async function waitForUartReset(page: Page, expected: number[], syncRate = 115200, flashRate = 460800) {
  const prompt = resetPrompt(page);
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('Try a manual reset');
  const held = await page.evaluate(() => window.trial);
  expect(held.signals.at(-1)).toEqual([true, false]); // DTR holds BOOT, RTS releases EN.
  expect(held.commands).toEqual(expected);
  expect([held.requests, held.opens, held.closes]).toEqual([1, 1, 0]);
  expect(held.baudRates).toEqual([syncRate]);
  expect(held.closedRates).toEqual([]);
  await expect(page.getByTestId('baud-select')).toContainText(String(flashRate));
  return prompt;
}

// On assisted classic boards every read rechecks the inspector identity and the
// original table on the same link. Only the default table can use GET_PARTITIONS.
async function checkRetainedRead(page: Page, before: Window['trial'], payload: number[]) {
  await expect(resetPrompt(page)).toBeHidden();
  const after = await page.evaluate(() => window.trial);
  expect([after.requests, after.opens, after.closes]).toEqual([1, before.opens, before.closes]);
  expect(after.baudRates).toEqual(before.baudRates);
  expect(after.closedRates).toEqual(before.closedRates);
  expect(after.signals).toEqual(before.signals);
  const table = before.reads[0][0];
  expect(after.commands.slice(before.commands.length)).toEqual([0xe2, table === 0x8000 ? 0xe1 : 0xe3, ...payload]);
  if (table !== 0x8000) expect(after.reads[before.reads.length]).toEqual([table, 3072]);
  return after;
}

async function releaseClassic(page: Page, before: Window['trial'], unplug = false) {
  if (unplug) await page.evaluate(() => window.trial.unplug());
  else await page.getByTestId('disconnect-btn').click();
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(before.closes + 1);
  const after = await page.evaluate(() => window.trial);
  expect([after.requests, after.opens, after.closes]).toEqual([1, before.opens, before.opens]);
  expect(after.closedRates).toEqual(before.baudRates);
  expect(after.commands).toEqual(before.commands);
  if (!unplug) expect(after.signals).toEqual([...before.signals, ...ch340Reset]);
  await expect(resetPrompt(page)).toBeHidden();
}

async function readClassicApps(page: Page, before: Window['trial']) {
  await page.getByText('Apps', { exact: true }).click();
  await expect(page.locator('.apps-tab')).toContainText('OTA selection: ota_1 (sequence 2)');
  const after = await checkRetainedRead(page, before, Array(5).fill(0xe3));
  expect(after.reads.slice(-5)).toEqual([
    [0x10000, 176], [0x110000, 176], [0x210000, 176], [0xd000, 32], [0xe000, 32],
  ]);
  return after;
}

for (const action of ['Continue', 'Cancel'] as const) {
  test('holds BOOT until ' + action + ' after failed automatic classic ESP32 synchronization', async ({ page }) => {
    const forbidden = await connect(page, 'classic-assisted-uart', 1500000, 'ESP32');
    const prompt = await waitForUartReset(page, unansweredSync);
    await prompt.getByRole('button', { name: action, exact: true }).click();
    await expect(prompt).toBeHidden();
    if (action === 'Continue') {
      const summary = page.getByTestId('device-summary');
      await expect(summary).toContainText('ESP32-D0WDQ6-V3');
      await expect(summary).toContainText('460,800 bps');
      await expect(summary).toContainText('40 MHz'); // UART_CLKDIV was sampled at 115200.
      await expect(page.getByTestId('baud-select')).toContainText('460800');
      const connected = await page.evaluate(() => window.trial);
      checkCh340Discovery(connected, 'guided');
      const after = await readClassicApps(page, connected);
      await releaseClassic(page, after);
    } else {
      await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(1);
      const released = await page.evaluate(() => window.trial);
      expect(released.baudRates).toEqual([115200]);
      expect(released.closedRates).toEqual([115200]);
      expect(released.signals.slice(-2)).toEqual(ch340Reset);
      await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
      expect(released.commands).toEqual(unansweredSync);
    }
    await expect(page.getByTestId('connect-btn')).toBeEnabled();
    await expect(page.getByTestId('baud-select')).toContainText('1500000');
    expect(forbidden).toEqual([]);
  });
}

for (const [scenario, bridge, rate] of [
  ['classic-assisted-uart', 'CH340', 115200],
  ['classic-ch343-assisted-uart', 'CH343', 1500000],
] as const) {
  test('uses one physical handle for guided classic ESP32 on ' + bridge + ' at ' + rate, async ({ page }) => {
    const forbidden = await connect(page, scenario, rate, 'ESP32');
    const prompt = await waitForUartReset(page, unansweredSync, rate, rate);
    await prompt.getByRole('button', { name: 'Continue', exact: true }).click();
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText('ESP32-D0WDQ6-V3');
    await expect(summary).toContainText('40 MHz');
    await expect(summary).toContainText(rate === 115200 ? '115,200 bps' : '1,500,000 bps');
    const connected = await page.evaluate(() => window.trial);
    expect([connected.requests, connected.opens, connected.closes]).toEqual([1, 1, 0]);
    expect(connected.baudRates).toEqual([rate]);
    expect(connected.closedRates).toEqual([]);
    expect(connected.commands).not.toContain(0x0f);
    expect(connected.commands.slice(0, 7)).toEqual([...unansweredSync, 8, 0x14]);
    expect(connected.signals).toEqual([...ch340Entry, ...ch340Entry]);
    const after = await readClassicApps(page, connected);
    await releaseClassic(page, after);
    expect(forbidden).toEqual([]);
  });
}

test('retains the guided classic ESP32 inspector at 921600 after CP2102 ROM entry at 115200', async ({ page }) => {
  const forbidden = await connect(page, 'cp2102-assisted-uart', undefined, 'ESP32');
  const prompt = await waitForUartReset(page, unansweredSync, 115200, 921600);
  await prompt.getByRole('button', { name: 'Continue', exact: true }).click();
  const summary = page.getByTestId('device-summary');
  await expect(summary).toContainText('ESP32-D0WDQ6-V3');
  await expect(summary).toContainText('40 MHz');
  await expect(summary).toContainText('921,600 bps');
  const connected = await page.evaluate(() => window.trial);
  expect(connected.baudRates).toEqual(cp2102Rates);
  expect(connected.closedRates).toEqual([115200]);
  expect(connected.signals).toEqual([...ch340Entry, ...ch340Entry]);
  const handshake = [...unansweredSync, ...ch340Handshake(true)];
  expect(connected.commands.slice(0, handshake.length)).toEqual(handshake);
  expect(connected.uploads).toEqual(esp32UartFirmware.segments.map(segment => [...segment.data]));
  const after = await readClassicApps(page, connected);
  await releaseClassic(page, after);
  expect(forbidden).toEqual([]);
});

async function retainedClassic(page: Page, scenario: Scenario) {
  const forbidden = await connect(page, scenario, undefined, 'ESP32');
  const prompt = await waitForUartReset(page, unansweredSync);
  await prompt.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-D0WDQ6-V3');
  const connected = await page.evaluate(() => window.trial);
  expect([connected.requests, connected.opens, connected.closes]).toEqual([1, 1, 0]);
  expect(connected.baudRates).toEqual(ch340Rates);
  expect(connected.closedRates).toEqual([115200]);
  expect(connected.signals).toEqual([...ch340Entry, ...ch340Entry]);
  return { connected, forbidden };
}

test('retains the guided classic ESP32 inspector across NVS, Apps and OTA with a default table', async ({ page }) => {
  const { connected, forbidden } = await retainedClassic(page, 'nvs-assisted-uart');
  expect(connected.reads).toEqual([[0x8000, 3072]]);
  await nvsMenu(page).click();
  const rows = page.locator('.nvs-inspector__table');
  await expect(rows).toContainText('sample_title');
  await expect(rows).toContainText('lab_station');
  const nvs = await checkRetainedRead(page, connected, [0xe3, 0xe3]);
  expect(nvs.reads.slice(-2)).toEqual([[0x312000, 3072], [0x312c00, 1024]]);
  const apps = await readClassicApps(page, nvs);
  await releaseClassic(page, apps);
  expect(forbidden).toEqual([]);
});

test('loads and previews LittleFS on the retained guided classic ESP32 inspector', async ({ page }) => {
  const { connected, forbidden } = await retainedClassic(page, 'lfs-assisted-uart');
  await expect(page.getByTestId('connection-status')).toContainText('Inspector connected');
  await filesystemMenu(page, 'LittleFS').click();
  const table = page.locator('.v-window-item--active .filesystem-table');
  await expect(table).toContainText('hello.txt');
  await checkFilesystemReads(page, 16);
  await previewHello(page, table);
  // Each 4 KiB block uses two bounded reads. Preview comes from the complete snapshot.
  const after = await checkRetainedRead(page, connected, Array(16 * 2).fill(0xe3));
  await releaseClassic(page, after);
  expect(forbidden).toEqual([]);
});

test('downloads and hashes a partition on the retained guided classic ESP32 inspector', async ({ page }) => {
  const { connected, forbidden } = await retainedClassic(page, 'flash-assisted-uart');
  await page.getByText('Flash Tools', { exact: true }).click();
  const backup = page.getByTestId('tool-backup-card');
  const integrity = page.getByTestId('tool-integrity-card');
  const bytes = flashImage().subarray(0xd000, 0xe000);
  await selectFlashPartition(page, backup);
  const download = page.waitForEvent('download');
  await backup.getByRole('button', { name: 'Download Selected Partition' }).click();
  await checkBinary(await download, 'settings_0xD000.bin', bytes);
  const saved = await checkRetainedRead(page, connected, [0xed, 0xed]);
  expect(saved.reads.slice(-2)).toEqual([[0xd000, 3072], [0xdc00, 1024]]);
  await selectFlashPartition(page, integrity);
  await integrity.getByTestId('tool-integrity-run').click();
  await expect(integrity.locator('code')).toHaveText(createHash('md5').update(bytes).digest('hex'));
  const hashed = await checkRetainedRead(page, saved, [0xe8]);
  expect(hashed.hashes).toEqual([[0xd000, 4096]]);
  await releaseClassic(page, hashed);
  expect(forbidden).toEqual([]);
});

test('drops the guided classic ESP32 inspector on a bad backup CRC without prompting or retrying', async ({ page }) => {
  const { connected, forbidden } = await retainedClassic(page, 'flash-bad-crc-assisted-uart');
  const files: Download[] = [];
  page.on('download', file => files.push(file));
  await page.getByText('Flash Tools', { exact: true }).click();
  await page.getByTestId('tool-backup-full').click();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(resetPrompt(page)).toBeHidden();
  const failed = await page.evaluate(() => window.trial);
  expect([failed.requests, failed.opens, failed.closes]).toEqual([1, 1, 1]);
  expect(failed.closedRates).toEqual(ch340Rates);
  expect(failed.signals).toEqual([...connected.signals, ...ch340Reset]);
  expect(failed.commands.slice(connected.commands.length)).toEqual([0xe2, 0xed, 0xed]);
  expect(failed.reads.slice(connected.reads.length)).toEqual([[0, 3072], [3072, 3072]]);
  expect(files).toHaveLength(0);
  expect(failed.mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

for (const changed of [false, true]) {
  test('guided classic ESP32 ' + (changed ? 'refuses a changed MAC before writer upload' : 'returns to inspection after writing'), async ({ page }) => {
    const { connected, forbidden } = await retainedClassic(page, changed ? 'flash-swap-assisted-uart' : 'flash-assisted-uart');
    await page.getByText('Flash Tools', { exact: true }).click();
    const bytes = Buffer.alloc(4096, 0xc0);
    const program = await selectBinary(page, bytes, '0xD000');
    await program.click();
    const confirm = page.getByRole('dialog').getByRole('button', { name: 'Flash Firmware', exact: true });
    await expect(confirm).toBeVisible();
    expect(forbidden).toEqual([]);
    expect(await page.evaluate(() => window.trial.commands)).toEqual(connected.commands);
    await confirm.click();
    if (changed) {
      await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
      const failed = await page.evaluate(() => window.trial);
      expect(failed.commands.slice(connected.commands.length)).toEqual([0xea, 8, ...classicIdentity.map(() => 10)]);
      expect(failed.uploads).toEqual(connected.uploads);
      expect(failed.mutations).toEqual([]);
      expect(failed.baudRates).toEqual([...ch340Rates, 115200]);
      expect(failed.closedRates).toEqual(failed.baudRates);
      return;
    }
    // The first confirmed write also loads the writer modules and refreshes the inspector.
    await expect(page.getByTestId('program-status')).toContainText(/Verified.*460,800 bps/, { timeout: 15000 });
    const refreshed = await page.evaluate(() => window.trial);
    expect(refreshed.signals).toEqual(connected.signals);
    expect(refreshed.baudRates).toEqual([...ch340Rates, ...ch340Rates, ...ch340Rates]);
    expect(refreshed.closedRates).toEqual(refreshed.baudRates.slice(0, -1));
    const writer = esp32UartWriterFirmware.segments.map(segment => [...segment.data]);
    expect(refreshed.uploads).toEqual([...connected.uploads, ...writer, ...connected.uploads]);
    const handoff = [0xea, ...ch340Handshake(false), 6, 0xe2];
    expect(refreshed.commands.slice(connected.commands.length).filter(op => op !== 5 && op !== 7)).toEqual([
      ...handoff, 0xe3, 0xe5, 0xe7, 0xe3, 0xe3, ...handoff, 0xe9, 0xe3,
    ]);
    expect(refreshed.mutations).toEqual([[0xe5, 0xd000], [0xe7, 0xd000]]);
    const backup = page.getByTestId('tool-backup-card');
    await selectFlashPartition(page, backup);
    const file = page.waitForEvent('download');
    await backup.getByRole('button', { name: 'Download Selected Partition' }).click();
    await checkBinary(await file, 'settings_0xD000.bin', bytes);
    await releaseClassic(page, await checkRetainedRead(page, refreshed, [0xed, 0xed]));
  });
}

for (const mode of ['ROM diagnostics', 'a baud change'] as const) {
  test('guided classic ESP32 resumes Apps after ' + mode + ' without another reset', async ({ page }) => {
    const { connected, forbidden } = await retainedClassic(page, 'classic-assisted-uart');
    const diagnostic = mode === 'ROM diagnostics';
    const pinned = [8, ...classicIdentity.map(() => 10)];
    if (diagnostic) {
      await page.getByText('Flash Tools', { exact: true }).click();
      const card = page.getByTestId('tool-register-card');
      await card.getByTestId('register-address-input').locator('input').fill('0x3FF44004');
      await card.getByTestId('register-read-btn').click();
      await expect(card).toContainText(/Read 0x3FF44004 = 0x0*80/i);
      const rom = await page.evaluate(() => window.trial);
      expect(rom.baudRates).toEqual([...ch340Rates, 115200]);
      expect(rom.closedRates).toEqual(ch340Rates);
      expect(rom.commands.slice(connected.commands.length)).toEqual([0xea, ...pinned, 10]);
      expect(rom.classicReads.slice(-8)).toEqual([...classicIdentity, 0x3ff44004]);
    } else {
      await selectBaud(page, 115200, [115200, 460800]);
    }
    await page.getByText('Apps', { exact: true }).click();
    await expect(page.locator('.apps-tab')).toContainText('OTA selection: ota_1 (sequence 2)');
    const after = await page.evaluate(() => window.trial);
    // Diagnostics leave the ROM listening at 115200. SYNC it in place before changing rate.
    const entry = diagnostic ? [...pinned, 10, ...ch340Handshake(false)] : [...pinned, 13];
    expect(after.commands.slice(connected.commands.length).filter(op => op !== 5 && op !== 7)).toEqual([
      0xea, ...entry, 6, 0xe2, ...Array(6).fill(0xe3),
    ]);
    expect(after.baudRates).toEqual([...ch340Rates, ...(diagnostic ? ch340Rates : [115200])]);
    expect(after.closedRates).toEqual(after.baudRates.slice(0, -1));
    expect(after.signals).toEqual(connected.signals);
    await releaseClassic(page, after);
    expect(forbidden).toEqual([]);
  });
}

test('releases the guided classic ESP32 inspector before starting Serial Monitor', async ({ page }) => {
  const { connected, forbidden } = await retainedClassic(page, 'monitor-assisted-uart');
  const { output, start, stop } = await selectMonitor(page, 'ESP32');
  await start.click();
  await expect(output).toContainText('Boot 1');
  const live = await page.evaluate(() => window.trial);
  expect(live.baudRates).toEqual([...ch340Rates, 115200]);
  expect(live.closedRates).toEqual(ch340Rates);
  expect(live.commands).toEqual(connected.commands);
  expect(live.signals.slice(connected.signals.length)).toEqual([[false, true], [false, false]]);
  await stop.click();
  await expect(start).toBeEnabled();
  expect(await page.evaluate(() => window.trial.closedRates)).toEqual(live.baudRates);
  expect(forbidden).toEqual([]);
});

for (const action of ['Disconnect', 'unplug'] as const) {
  test('drops a pending guided classic ESP32 read on ' + action + ' without waiting for more bytes', async ({ page }) => {
    const { connected, forbidden } = await retainedClassic(page, 'classic-assisted-uart');
    await pauseReadAt(page, 0x10000);
    await page.getByText('Apps', { exact: true }).click();
    await page.waitForFunction(() => Boolean(window.trial.resume));
    const paused = await checkRetainedRead(page, connected, [0xe3]);
    // Deliberately withhold the pending reply. A cancelled stream cannot be reused.
    await releaseClassic(page, paused, action === 'unplug');
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.locator('.apps-tab__card')).toHaveCount(0);
    expect(forbidden).toEqual([]);
  });
}

test('discards a retained guided classic ESP32 session if the flash identity changes', async ({ page }) => {
  const { connected, forbidden } = await retainedClassic(page, 'classic-stale-assisted-uart');
  await page.getByText('Apps', { exact: true }).click();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(page.locator('.apps-tab__card')).toHaveCount(0);
  const after = await page.evaluate(() => window.trial);
  expect([after.requests, after.opens, after.closes]).toEqual([1, 1, 1]);
  expect(after.commands.slice(connected.commands.length)).toEqual([0xe2]);
  expect(after.closedRates).toEqual(ch340Rates);
  expect(forbidden).toEqual([]);
});

test('skips the CH340 baud change for classic ESP32 Apps when the user selects 115200', async ({ page }) => {
  const forbidden = await connect(page, 'uart', 460800, 'ESP32');
  const summary = page.getByTestId('device-summary');
  await expect(summary).toContainText('460,800 bps');
  await selectBaud(page, 115200, [115200, 460800]);
  await expect(summary).toContainText('115,200 bps');
  await expect(summary).toContainText('40 MHz');
  await page.getByText('Apps', { exact: true }).click();
  await expect(page.locator('.apps-tab__card')).toHaveCount(3);
  const { requests, opens, closes, commands, baudRates, closedRates } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 2, 2]);
  expect(baudRates).toEqual([...ch340Rates, 115200]);
  expect(closedRates).toEqual(baudRates);
  expect(commands.filter(op => op === 0x0f)).toHaveLength(1);
  expect(forbidden).toEqual([]);
});

test('reports classic ESP32 download mode at 115200 without exposing the banner or repeating SYNC', async ({ page }) => {
  const forbidden = await connect(page, 'classic-download-uart', 115200, 'ESP32');
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-D0WDQ6-V3');
  await page.getByText('Session Log', { exact: true }).click();
  const log = page.locator('.log-output');
  await expect(log).toContainText('ESP32 is still in UART download mode. Release BOOT or remove the GPIO0 jumper');
  await expect(log).not.toContainText(/POWERON_RESET|DOWNLOAD_BOOT|waiting for download|aa:bb:cc/i);
  const { commands, baudRates, closedRates, signals, mutations } = await page.evaluate(() => window.trial);
  expect(baudRates).toEqual([115200]);
  expect(closedRates).toEqual(baudRates);
  expect(signals).toEqual([...ch340Entry, ...ch340Reset]);
  expect(commands.filter(op => op !== 5 && op !== 7)).toEqual([
    8, 0x14, ...classicDiscovery.map(() => 10), 13, 6, 0xe2, 0xe9, 0xe3,
  ]);
  expect(mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

for (const repeat of [false, true]) {
  test('tries automatic UART entry again after assistance when the next session ' +
    (repeat ? 'also needs help' : 'succeeds'), async ({ page }) => {
    const forbidden = await connect(page, repeat ? 'repeat-assisted-uart' : 'once-assisted-uart');
    const prompt = await waitForUartReset(page, unansweredSync, 921600, 921600);
    await prompt.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
    const start = await page.evaluate(() => window.trial.commands.length);
    await page.getByText('Apps', { exact: true }).click();
    if (repeat) {
      await expect(prompt).toBeVisible();
      expect(await page.evaluate(n => window.trial.commands.slice(n), start)).toEqual(unansweredSync);
      await prompt.getByRole('button', { name: 'Continue', exact: true }).click();
    }
    await expect(page.locator('.apps-tab__card')).toHaveCount(3);
    await expect(prompt).toBeHidden();
    const after = await page.evaluate(() => window.trial);
    const handshake = [...(repeat ? unansweredSync : []), 8, 0x14];
    expect(after.commands.slice(start, start + handshake.length)).toEqual(handshake);
    expect([after.requests, after.opens, after.closes]).toEqual([1, 2, 2]);
    expect(after.mutations).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

test('never retries a later classic ESP32 Apps timeout on CH340', async ({ page }) => {
  const forbidden = await connect(page, 'classic-later-timeout-uart', undefined, 'ESP32');
  await expect(page.getByTestId('device-summary')).toContainText('460,800 bps');
  const before = await page.evaluate(() => window.trial.commands.length);
  await page.getByText('Apps', { exact: true }).click();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(resetPrompt(page)).toBeHidden();
  const { requests, opens, closes, commands, baudRates } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 2, 2]);
  expect(baudRates).toEqual([...ch340Rates, 115200]);
  expect(commands.slice(before)).toEqual(unansweredSync);
  expect(forbidden).toEqual([]);
});

test('dismisses guided UART reset on unplug without a second SYNC sequence', async ({ page }) => {
  const forbidden = await connect(page, 'classic-assisted-uart', undefined, 'ESP32');
  const prompt = await waitForUartReset(page, unansweredSync);
  await page.evaluate(() => window.trial.unplug());
  await expect(prompt).toBeHidden();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  const { requests, opens, closes, commands, uploads } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 1, 1]);
  expect(await page.evaluate(() => window.trial.closedRates)).toEqual([115200]);
  await expect(page.getByTestId('baud-select')).toContainText('921600');
  expect(commands).toEqual(unansweredSync);
  expect(uploads).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('stops classic ESP32 after a single guided UART retry when SYNC stays silent', async ({ page }) => {
  const forbidden = await connect(page, 'classic-silent-uart', undefined, 'ESP32');
  const prompt = await waitForUartReset(page, unansweredSync);
  await prompt.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('The board did not respond in time.', { exact: false })).toBeVisible();
  await expect(prompt).toBeHidden();
  const { requests, opens, closes, commands, signals } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 1, 1]);
  expect(await page.evaluate(() => window.trial.closedRates)).toEqual([115200]);
  expect(commands).toEqual([...unansweredSync, ...unansweredSync]);
  expect(signals.slice(-2)).toEqual([[false, true], [false, false]]);
  expect(forbidden).toEqual([]);
});

for (const [scenario, target, rate, expected] of [
  ['connect-timeout-usb', 'ESP32-S3', 115200, unansweredSync],
  ['security-timeout-uart', 'ESP32-S3', 921600, [8, 0x14]],
  ['security-timeout-uart', 'ESP32', 115200, [8, 0x14]],
] as const) {
  test('skips guided UART reset on ' + scenario + ' for ' + target, async ({ page }) => {
    const forbidden = await connect(page, scenario, undefined, target);
    const timeout = page.getByRole('dialog').filter({ hasText: 'The board did not respond in time.' });
    await expect(timeout).toBeVisible({ timeout: 10_000 });
    await expect(resetPrompt(page)).toBeHidden();
    const { requests, opens, closes, commands, baudRates } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 1, 1]);
    expect(baudRates).toEqual([rate]);
    expect(commands).toEqual(expected);
    expect(forbidden).toEqual([]);
  });
}

test('restricts classic ESP32 diagnostics to the 81 read-only ROM presets', async ({ page }) => {
  const { card, address, value, mask, read, write, forbidden } = await openRegisters(page, 'uart', 'ESP32');
  for (const unavailable of ['0x60004004', '0x60091004', '0x3FF446FC', '0x3FF5A000']) {
    await address.fill(unavailable);
    await expect(read).toBeDisabled();
    await expect(write).toBeDisabled();
  }
  const quickSelect = card.locator('.register-quick-select input');
  await quickSelect.click();
  const gpio = page.getByRole('option', { name: /GPIO_OUT_REG/ });
  await expect(gpio).toHaveAttribute('aria-setsize', '81');
  await gpio.click();
  await expect(address).toHaveValue(/0x3ff44004/i);
  await expect(card).toContainText('Read only');
  for (const field of [value, mask, write]) await expect(field).toBeDisabled();
  await read.click();
  await expect(card).toContainText(/Read 0x3FF44004 = 0x0*80/i);
  const { commands, registers, classicReads, opens, closes, baudRates, closedRates } = await page.evaluate(() => window.trial);
  expect([opens, closes]).toEqual([2, 2]);
  expect(baudRates).toEqual([...ch340Rates, 115200]);
  expect(closedRates).toEqual(baudRates);
  await expect(page.getByTestId('baud-select')).toContainText('460800');
  expect(registers).toEqual([[0x3ff44004]]);
  expect(classicReads.slice(-8)).toEqual([...classicIdentity, 0x3ff44004]);
  expect(commands.slice(commands.lastIndexOf(8))).toEqual([8, ...Array(8).fill(10)]);
  expect(forbidden).toEqual([]);
});

for (const [bridge, rate] of [
  [{ usbVendorId: 0x1a86, usbProductId: 0x7522 }, 460800],
  [{ usbVendorId: 0x10c4, usbProductId: 0xea60 }, 921600],
] as const) {
  test('confirms C3 ROM identity before and after the UART switch to ' + rate, async ({ page }) => {
    const forbidden = await connect(page, 'uart', undefined, 'ESP32-C3', { bridge: { info: bridge, transferRate: rate } });
    await expect(page.getByTestId('device-summary')).toContainText('ESP32-C3 (QFN32) (revision v0.4)');
    await expect(page.getByTestId('baud-select')).toContainText(String(rate));
    const { baudRates, closedRates, commands, uploads, opens, closes } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([1, 1]);
    expect(baudRates).toEqual([115200, rate]);
    expect(closedRates).toEqual(baudRates);
    expect(commands.slice(0, 9)).toEqual([8, 0x14, 10, 10, 0x0f, 0x14, 10, 10, 13]);
    expect(uploads).toEqual([[...c3UartFirmware.segments[0].data]]);
    expect(forbidden).toEqual([]);
  });
}

for (const model of riscvChips) {
  test('detects ' + model.name + ' over native USB in one upload and detects S3 on the same port after reconnect', async ({ page }) => {
    const forbidden = await connect(page, 'usb', 1500000, model.target);
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText(model.usbName);
    await expect(summary).toContainText(model.crystal);
    if (model.name === 'H2') {
      await expect(summary).toContainText('ESP32-H2 (QFN32)');
      await expect(summary).toContainText('4 mm x 4 mm');
      await expect(summary.locator('.detail-card__item').filter({
        has: page.getByText('Embedded Flash', { exact: true }),
      })).toContainText('4MB');
    } else if (model.name === 'C3') {
      await expect(summary).toContainText('5 mm x 5 mm');
      await expect(summary.locator('.detail-card__item').filter({
        has: page.getByText('Embedded Flash', { exact: true }),
      })).toContainText(/4MB.*XMC/);
    } else {
      await expect(summary).toContainText('Wi-Fi 6');
      await expect(summary).not.toContainText('ESP32-H2');
    }
    await expect(summary).toContainText('USB Serial/JTAG');
    await expect(summary).toContainText(/aa:bb:cc:dd:ee:ff/i);
    await expect(summary).toContainText('Secure Boot');
    await expect(summary).not.toContainText(/ESP32-S3|Embedded PSRAM/);
    await expect(page.getByTestId('connection-status')).toContainText(model.target);
    const baud = page.getByTestId('baud-select');
    await expect(baud).toContainText('1500000');
    await selectBaud(page, 460800);
    await expect(summary).toContainText('USB Serial/JTAG');
    await expect(summary).not.toContainText('Connection Baud');
    const first = await page.evaluate(() => window.trial);
    expect([first.requests, first.opens, first.closes]).toEqual([1, 1, 1]);
    expect(first.commands).toEqual([8, 0x14, 10, 10, 13, 5, 7, 6, 0xe2, 0xe9, 0xe3]);
    expect(first.uploads).toEqual([[...model.usb.segments[0].data]]);
    await page.getByTestId('disconnect-btn').click();
    await expect(page.getByTestId('connect-btn')).toBeEnabled();
    await page.evaluate(() => window.trial.swapChip());
    await page.getByTestId('connect-btn').click();
    await expect(summary).toContainText('ESP32-S3');
    await expect(summary).not.toContainText(model.target);
    await expect(summary).toContainText('40 MHz');
    const second = await page.evaluate(() => window.trial);
    expect([second.requests, second.opens, second.closes]).toEqual([2, 2, 2]);
    expect(second.baudRates).toEqual([115200, 115200]);
    await expect(baud).toContainText('460800');
    expect(forbidden).toEqual([]);
  });

  test('detects ' + model.name + ' over CH343 UART and reopens at the selected baud rate for Apps and OTA', async ({ page }) => {
    const forbidden = await connect(page, 'uart', undefined, model.target);
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText(model.uartName);
    await expect(summary).toContainText(model.crystal);
    await expect(summary.locator('.detail-card__item').filter({
      has: page.getByText('Connection Baud', { exact: true }),
    })).toContainText('921,600 bps');
    await expect(page.getByTestId('connection-status')).toContainText(model.target);
    await selectBaud(page, 1500000);
    await page.getByText('Apps', { exact: true }).click();
    const selected = page.locator('.apps-tab__card').filter({ hasText: 'trial_b' });
    await expect(selected).toContainText(model.name === 'C3' ? '0x40381234' : '0x40801234');
    await expect(selected).toContainText('OTA selected');
    const { requests, opens, closes, commands, baudRates, uploads } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 2, 2]);
    expect(baudRates).toEqual([921600, 1500000]);
    expect(commands.slice(0, 5)).toEqual([8, 0x14, 10, 10, 13]);
    expect(commands.filter(op => op === 0xe9)).toHaveLength(1);
    const inspector = [...model.uart.segments[0].data];
    expect(uploads).toEqual([inspector, inspector]);
    expect(forbidden).toEqual([]);
  });
}

const c3DownloadBanner = [
  'ESP-ROM:esp32c3-api1-20210207\r\nBuild:Feb  7 2021\r\n',
  'rst:0x15 (USB_UART_CHIP_RESET),boot:0x4 (DOWNLOAD(USB/UART0/1))\r\n',
  'Saved PC:0x40380044\r\nwaiting for download\r\n',
];

const usbDownloadBanners = {
  C3: c3DownloadBanner,
  C6: [
    'ESP-ROM:esp32c6-20220919\r\nBuild:Sep 19 2022\r\n',
    'rst:0x15 (USB_UART_HPSYS),boot:0x4 (DOWNLOAD(USB/UART0/SDIO_FEI_FEO))\r\n',
    'Saved PC:0x4080041e\r\nwaiting for download\r\n',
  ],
  H2: [
    'ESP-ROM:esp32h2-20221101\r\nBuild:Nov  1 2022\r\n',
    'rst:0x15 (USB_UART_HPSYS),boot:0x4 (DOWNLOAD(USB/UART0))\r\n',
    'Saved PC:0x4080041e\r\nwaiting for download\r\n',
  ],
};

for (const model of riscvChips) {
  test('shows ' + model.name + ' USB reset guidance without probing the ROM again or exposing boot output', async ({ page }) => {
    const forbidden = await connect(page, 'usb', undefined, model.target, { resetBanner: usbDownloadBanners[model.name] });
    await expect(page.getByTestId('device-summary')).toContainText(model.usbName);
    await page.getByText('Session Log', { exact: true }).click();
    const log = page.locator('.log-output');
    await expect(log).toContainText(model.target + ' is still in USB download mode. Release BOOT (GPIO9) and press EN/RESET');
    await expect(log).not.toContainText(/ESP-ROM:|USB_UART_|Saved PC:|waiting for download|aa:bb:cc/i);
    const { requests, opens, closes, commands, signals, mutations } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 1, 1]);
    expect(signals).toEqual([
      [false, false], [true, false], [true, true], [false, true], [false, false],
      [false, true], [false, false],
    ]);
    expect(commands).toEqual([8, 0x14, 10, 10, 13, 5, 7, 6, 0xe2, 0xe9, 0xe3]);
    expect(mutations).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

test('ignores a C3 USB reset banner on CH340K UART', async ({ page }) => {
  const forbidden = await connect(page, 'uart', 115200, 'ESP32-C3', {
    bridge: { info: { usbVendorId: 0x1a86, usbProductId: 0x7522 } },
    resetBanner: c3DownloadBanner,
  });
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-C3 (QFN32) (revision v0.4)');
  await page.getByText('Session Log', { exact: true }).click();
  const log = page.locator('.log-output');
  await expect(log).toContainText('Port released.');
  await expect(log).not.toContainText(/USB download mode|ESP-ROM:|USB_UART_|waiting for download/i);
  const { commands, signals, mutations } = await page.evaluate(() => window.trial);
  expect(signals).toEqual([...ch340Entry, ...ch340Reset]);
  expect(commands).toEqual([8, 0x14, 10, 10, 13, 5, 7, 6, 0xe2, 0xe9, 0xe3]);
  expect(mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('retries an unavailable H2 native USB port after disconnecting from UART', async ({ page }) => {
  const forbidden = await connect(page, 'native-open-error-uart', undefined, 'ESP32-H2');
  const summary = page.getByTestId('device-summary');
  await expect(summary).toContainText('ESP32-H2 (revision v0.1)');
  await expect(summary).toContainText('921,600 bps');
  const first = await page.evaluate(() => window.trial);
  expect(first.uploads).toEqual([[...h2UartFirmware.segments[0].data]]);
  expect([first.opens, first.closes]).toEqual([1, 1]);
  await page.getByTestId('disconnect-btn').click();
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await page.evaluate(() => window.trial.selectPort('usb'));
  await page.getByTestId('connect-btn').click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Serial port unavailable' });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText('Port Busy');
  await expect(dialog).toContainText('USB Single Serial (UART)');
  await expect(dialog).toContainText('USB Serial/JTAG');
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(summary).toHaveCount(0);
  const failed = await page.evaluate(() => window.trial);
  expect([failed.requests, failed.opens, failed.closes]).toEqual([2, 1, 1]);
  expect(failed.baudRates).toEqual([921600, 115200]);
  expect(failed.commands).toEqual(first.commands);
  expect(failed.uploads).toEqual(first.uploads);

  await dialog.getByRole('button', { name: 'Got it' }).click();
  await page.getByTestId('connect-btn').click();
  await expect(summary).toContainText('ESP32-H2 (revision v0.1)');
  await expect(summary).toContainText(/aa:bb:cc:dd:ee:ff/i);
  await expect(summary).toContainText('USB Serial/JTAG');
  await expect(summary).not.toContainText('Connection Baud');
  const retry = await page.evaluate(() => window.trial);
  expect([retry.requests, retry.opens, retry.closes]).toEqual([3, 2, 2]);
  expect(retry.baudRates).toEqual([921600, 115200, 115200]);
  expect(retry.uploads).toEqual([...first.uploads, [...h2Firmware.segments[0].data]]);
  expect(forbidden).toEqual([]);
});

test('continues H2 UART discovery when the native USB port disconnects', async ({ page }) => {
  const forbidden = await connect(page, 'native-unplug-uart', undefined, 'ESP32-H2');
  const summary = page.getByTestId('device-summary');
  await expect(summary).toContainText('ESP32-H2 (revision v0.1)');
  await expect(summary).toContainText('921,600 bps');
  const { requests, opens, closes, baudRates, commands, uploads } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 1, 1]);
  expect(baudRates).toEqual([921600]);
  expect(commands.slice(-2)).toEqual([0xe9, 0xe3]);
  expect(uploads).toEqual([[...h2UartFirmware.segments[0].data]]);
  expect(forbidden).toEqual([]);
});

for (const model of additionalChips) {
  const classic = model.target === 'ESP32';
  test('reads ' + model.name + ' NVS, application headers and OTA on demand from the original layout', async ({ page }) => {
    const forbidden = await connect(page, classic ? 'nvs-uart' : 'nvs-usb', undefined, model.target);
    const { panel } = await openNvs(page, model.target);
    await expect(panel.locator('.nvs-inspector__table')).toContainText('North fixture');
    await page.getByText('Apps', { exact: true }).click();
    const selected = page.locator('.apps-tab__card').filter({ hasText: 'trial_b' });
    await expect(selected).toContainText('Weather station');
    await expect(selected).toContainText(classic ? '0x40081234' : model.name === 'C3' ? '0x40381234' : '0x40801234');
    await expect(selected).toContainText('OTA selected');
    await expect(page.locator('.apps-tab')).toContainText('OTA selection: ota_1 (sequence 2)');
    const { opens, closes, commands, reads } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([3, 3]);
    expect(commands.filter(op => op === 0xe9)).toHaveLength(1);
    expect(reads.filter(([at]) => at === 0xc000)).toHaveLength(3);
    expect(forbidden).toEqual([]);
  });

  test('uses ' + model.name + ' detection for a LittleFS snapshot and previews without reopening', async ({ page }) => {
    const forbidden = await connect(page, classic ? 'lfs-uart' : 'lfs-usb', undefined, model.target);
    const { table } = await openFilesystem(page, 'LittleFS', model.target);
    await expect(table).toContainText('hello.txt');
    await checkFilesystemReads(page, 16);
    await previewHello(page, table);
    const { opens, closes, commands } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([2, 2]);
    expect(commands.filter(op => op === 0xe9)).toHaveLength(1);
    expect(forbidden).toEqual([]);
  });
}

for (const model of riscvChips) {
  test('uses only ' + model.name + ' ROM register presets and restores the GPIO date field', async ({ page }) => {
    const { card, address, value, mask, read, write, confirm, forbidden } = await openRegisters(page, 'usb', model.target);
    const c3 = model.name === 'C3';
    const out = c3 ? 0x60004004 : 0x60091004;
    const date = c3 ? 0x600046fc : 0x600916fc;
    await expect(address).toHaveAttribute('placeholder', '0x' + out.toString(16));
    await address.fill(c3 ? '0x600916FC' : '0x600046FC'); // The other register bank is unavailable.
    await expect(read).toBeDisabled();
    await expect(card.locator('.register-info')).toContainText(model.target);
    await expect(card.locator('.register-info__link a')).toHaveAttribute('href', new RegExp('esp32[-_]' + model.module, 'i'));
    await address.fill('0x600910EC');
    if (model.name === 'C6') {
      await read.click();
      await expect(card).toContainText(/Read 0x600910EC = 0x0*10/i);
    } else {
      await expect(read).toBeDisabled();
    }
    await address.fill('0x' + out.toString(16));
    await expect(write).toBeDisabled();
    await read.click();
    await expect(card).toContainText(new RegExp('Read 0x' + out.toString(16) + ' = 0x0*80', 'i'));
    await address.fill('0x' + date.toString(16));
    await value.fill('0xC0');
    await mask.fill('0xFF');
    await write.click();
    await confirm.click();
    await expect(card).toContainText(/Before 0xA1234567.*Test 0xA12345C0.*Restored 0xA1234567/i);
    const { registers, commands, opens, closes } = await page.evaluate(() => window.trial);
    const extra = model.name === 'C6' ? [[0x600910ec]] : [];
    expect(registers).toEqual([...extra, [out], [date], [date], [date, 0xc0, 0xff, 0], [date], [date, 0x67, 0xff, 0], [date]]);
    expect(commands.filter(op => op === 6)).toHaveLength(1);
    expect([opens, closes]).toEqual([3 + extra.length, 3 + extra.length]);
    expect(forbidden).toEqual([]);
  });
}

for (const model of additionalChips) {
  const classic = model.target === 'ESP32';
  test('rejects an S3 boot image on ' + model.name + ' before loading a writer or reopening the port', async ({ page }) => {
    const { forbidden } = await openFlashTools(page, 'flash-erase', model.target);
    const image = Buffer.alloc(512);
    image.set([0xe9, 1]); // ESP image with one segment.
    image.writeUInt32LE(0x40381234, 4);
    image.writeUInt16LE(9, 12); // S3 image chip ID.
    image[23] = 1;
    image.writeUInt32LE(0x3c000020, 24);
    image.writeUInt32LE(256, 28);
    const program = await selectBinary(page, image, '0x0');
    if (classic) {
      await page.getByTestId('flash-preset-select').click();
      await page.getByRole('option', { name: /Bootloader/ }).click();
      await expect(page.getByTestId('flash-offset-input').locator('input')).toHaveValue('0x1000');
    }
    await confirmMutation(page, program, 'Flash Firmware');
    await expect(page.getByTestId('program-status')).toContainText(/firmware targets a different chip/i);
    await expect(page.getByTestId('connection-status')).toContainText(model.target);
    const { opens, closes, mutations } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([1, 1]);
    expect(mutations).toEqual([]);
    expect(forbidden).toEqual([]);
  });

  for (const transport of ['usb', 'uart'] as const) {
    if (classic && transport === 'usb') continue;
    test('loads only the ' + model.name + ' writer after confirmation and refreshes with the ' + model.name + ' inspector over ' + transport, async ({ page }) => {
      const uart = transport === 'uart';
      const scenario = uart ? 'flash-erase-uart' : 'flash-erase';
      const { integrity, compute, forbidden } = await openFlashTools(page, scenario, model.target);
      const expected = flashImage();
      await selectFlashPartition(page, integrity);
      await compute.click();
      const digest = createHash('md5').update(expected.subarray(0xd000, 0xe000)).digest('hex');
      await expect(integrity.locator('code')).toHaveText(digest);
      if (uart && !classic) await selectBaud(page, 460800);
      const bytes = Buffer.alloc(4096, 0xc0);
      bytes.copy(expected, 0x13000);
      const program = await selectBinary(page, bytes, '0x13000');
      await program.click();
      const confirm = page.getByRole('dialog').getByRole('button', { name: 'Flash Firmware', exact: true });
      await expect(confirm).toBeVisible();
      expect(forbidden).toEqual([]);
      await confirm.click();
      // This UI result follows three separate sessions for programming, readback and table refresh.
      await expect(page.getByTestId('program-status')).toContainText(
        uart ? /Verified.*460,800 bps/ : /Verified.*USB Serial\/JTAG/,
        { timeout: 15_000 },
      );
      await expect(integrity.locator('code')).toHaveCount(0);
      await checkChip(page, expected);
      const { uploads, commands, mutations, hashes, baudRates, opens, closes } = await page.evaluate(() => window.trial);
      // The original Xtensa images transfer separate instruction and data segments.
      const inspector = (uart || classic ? model.uart : model.usb).segments.map(s => [...s.data]);
      const writer = (uart || classic ? model.uartWriter : model.writer).segments.map(s => [...s.data]);
      expect(uploads).toEqual([...inspector, ...inspector, ...writer, ...inspector, ...inspector]);
      if (classic) {
        expect(baudRates).toEqual(Array(5).fill(ch340Rates).flat());
        expect(await page.evaluate(() => window.trial.closedRates)).toEqual(baudRates);
        const syncs = commands.flatMap((op, i) => op === 8 ? [i] : []);
        expect(syncs).toHaveLength(5);
        for (const at of syncs) {
          const handshake = ch340Handshake(at === 0);
          expect(commands.slice(at, at + handshake.length)).toEqual(handshake);
        }
      } else {
        expect(baudRates).toEqual(uart ? [921600, 921600, 460800, 460800, 460800] : Array(5).fill(115200));
      }
      const prefix = model.module;
      expect(forbidden.map(url => new URL(url).pathname.split('/').at(-1)).sort())
        .toEqual([`firmware-${prefix}-writer-uart.ts`, `${prefix}-programmer.ts`,
          ...(classic ? [] : [`firmware-${prefix}-writer.ts`])].sort());
      expect(commands.filter(op => op === 0xe9)).toHaveLength(2);
      expect(mutations).toEqual([[0xe5, 0x13000], [0xe7, 0x13000]]);
      // A writer always verifies its own sector with E3, even on chips with checked inspectors.
      const verify = commands.indexOf(0xe7) + 1;
      expect(commands.slice(verify, verify + 2)).toEqual([0xe3, 0xe3]);
      expect(hashes).toEqual([[0xd000, 4096]]);
      expect([opens, closes]).toEqual([5, 5]);
    });
  }

  for (const phase of ['programming', 'refresh'] as const) {
    test('rejects a switch from ' + model.name + ' to ' + (model.name === 'C6' ? 'H2' : 'S3') + ' on the same port during ' + phase, async ({ page }) => {
      const refreshing = phase === 'refresh';
      const scenario = refreshing ? 'flash-chip-swap' : 'flash-erase';
      const { backup } = await openFlashTools(page, scenario, model.target);
      await selectFlashPartition(page, backup);
      if (!refreshing) await page.evaluate(() => window.trial.swapChip());
      await confirmMutation(page, backup.getByRole('button', { name: 'Erase Selected Partition' }), 'Erase Flash');
      await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
      const { commands, mutations, opens, closes } = await page.evaluate(() => window.trial);
      expect([opens, closes]).toEqual(refreshing ? [3, 3] : [2, 2]);
      expect(mutations).toEqual(refreshing ? [[0xe5, 0xd000]] : []);
      expect(commands.slice(commands.lastIndexOf(8))).toEqual(classic ? [8, 10] : [8, 0x14]);
    });
  }
}

async function openMonitor(page: Page, scenario: Scenario, flashRate?: number, target: TrialChip = 'ESP32-S3') {
  const forbidden = await connect(page, scenario, flashRate, target);
  return { forbidden, ...await selectMonitor(page, target) };
}

async function selectMonitor(page: Page, target: TrialChip = 'ESP32-S3') {
  await expect(page.getByTestId('device-summary')).toContainText(target);
  const nav = (name: string) => page.locator('.app-drawer__list-item').filter({ hasText: name });
  await nav('Serial Monitor').click();
  const shell = page.locator('.monitor-shell');
  const action = (name: string) => shell.getByRole('button', { name, exact: true });
  const output = shell.locator('.monitor-terminal__output');
  const status = shell.locator('.monitor-card__status');
  const input = shell.locator('.monitor-input input');
  const start = action('Start');
  const stop = action('Stop');
  await expect(start).toBeEnabled();
  await expect(status).toHaveText('Stopped');
  await expect(action('Reset')).toBeDisabled();
  await expect(input).toBeDisabled();
  return { action, input, nav, output, start, status, stop };
}

for (const [transport, target] of [['usb', 'ESP32-S3'], ['uart', 'ESP32-S3'], ['uart', 'ESP32']] as const) {
  test('Serial Monitor preserves input and output and returns to inspection over ' + transport + ' on ' + target, async ({ page }) => {
    const { action, forbidden, input, nav, output, start, status, stop } = await openMonitor(
      page, transport === 'usb' ? 'monitor-usb' : 'monitor-uart', 1500000, target,
    );
    const baud = page.getByTestId('baud-select');
    if (transport === 'uart') {
      await expect(baud).toContainText('Monitor baud rate');
      await expect(baud).toContainText('115200');
      await baud.click();
      await page.getByRole('option', { name: '460800', exact: true }).click();
    } else {
      await expect(baud).toContainText('1500000');
      await expect(baud.locator('.v-field')).not.toHaveClass(/v-field--disabled/);
      await expect(page.locator('.monitor-shell')).toContainText('USB Serial/JTAG');
    }
    const commandsBefore = await page.evaluate(() => window.trial.commands);
    await start.click();
    await expect(status).toHaveText('Live');
    await expect(baud.locator('.v-field')).toHaveClass(/v-field--disabled/);
    await expect(nav('Apps')).toHaveClass(/v-list-item--disabled/);
    await expect(nav('Flash Tools')).toHaveClass(/v-list-item--disabled/);
    await expect(output.locator('.ansi-fg-32')).toHaveText('Boot 1 ☃');
    await expect(output).toHaveText('Boot 1 ☃ <b>raw</b>');
    await expect(output.locator('b')).toHaveCount(0);

    await action('Pause').click();
    await page.evaluate(() => window.trial.emitText('Buffered while paused\n'));
    await input.fill('café');
    await input.press('Enter');
    await input.fill('next');
    await action('Send').click();
    await input.press('Control+c');
    await expect.poll(() => page.evaluate(() => window.trial.monitorTx))
      .toEqual([...Buffer.from('café\nnext\n\x03')]);
    await expect(output).not.toContainText('Buffered while paused');
    await action('Resume').click();
    await expect(output).toContainText('Buffered while paused');
    await action('Clear').click();
    await expect(output).toHaveText('');
    await action('Reset').click();
    await expect(output).toContainText('Boot 2 ☃');
    await stop.click();
    await expect(start).toBeEnabled();
    await expect(status).toHaveText('Stopped');
    await expect(output).toContainText('Boot 2 ☃');
    await expect(baud.locator('.v-field')).not.toHaveClass(/v-field--disabled/);
    const afterStop = await page.evaluate(() => window.trial);
    expect([afterStop.opens, afterStop.closes, afterStop.monitorResets]).toEqual([2, 2, 2]);
    expect(afterStop.commands).toEqual(commandsBefore);

    await nav('Apps').click();
    await expect(page.locator('.apps-tab__card')).toHaveCount(3);
    const flashRate = target === 'ESP32' ? 460800 : 1500000;
    await expect(baud).toContainText(String(flashRate));
    const { opens, closes, requests, baudRates, commands } = await page.evaluate(() => window.trial);
    expect([opens, closes, requests]).toEqual([3, 3, 1]);
    expect(baudRates).toEqual(target === 'ESP32' ? [...ch340Rates, 460800, ...ch340Rates]
      : transport === 'usb' ? [115200, 115200, 115200] : [flashRate, 460800, flashRate]);
    const handshake = target === 'ESP32' ? ch340Handshake(false) : [8, 0x14, 10, 10, 13];
    expect(commands.slice(commandsBefore.length, commandsBefore.length + handshake.length)).toEqual(handshake);
    expect(forbidden).toEqual([]);
  });
}

test('a stopped recording remains available after USB disconnect without showing a UART session', async ({ page }) => {
  const { start, output, nav, action } = await openMonitor(page, 'monitor-usb');
  await page.getByRole('checkbox', { name: 'Record from start' }).check();
  await start.click();
  await expect(output).toContainText('Boot 1');
  await page.getByTestId('disconnect-btn').click();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await nav('Serial Monitor').click();
  await expect(action('Save recording')).toBeEnabled();
  await expect(page.locator('.monitor-card__subtitle')).toHaveCount(0);
  await expect(start).toBeDisabled();
});

test('Serial Monitor records incoming bytes independently of filters, pause and scroll position', async ({ page }) => {
  const { action, forbidden, input, nav, output, start, stop } = await openMonitor(page, 'monitor-usb');
  await page.getByRole('checkbox', { name: 'Record from start' }).check();
  await start.click();
  await expect(output.locator('.ansi-fg-32')).toHaveText('Boot 1 ☃');
  const filter = page.getByPlaceholder('Filter output');
  await filter.fill('absent line');
  await expect(page.locator('.monitor-terminal__empty')).toHaveText('No lines match this filter.');
  await action('Pause').click();
  await page.evaluate(() => window.trial.emitText('private rx\r\n'));
  await filter.clear();
  await expect(output).not.toContainText('private rx');
  await action('Resume').click();
  await expect(output).toContainText('private rx');

  for (const ending of ['CR', 'CRLF', 'None']) {
    await page.getByTestId('monitor-line-ending').click();
    await page.getByRole('option', { name: ending, exact: true }).click();
    await input.fill('tx-' + ending);
    await input.press('Enter');
  }
  await expect.poll(() => page.evaluate(() => window.trial.monitorTx)).toEqual([...Buffer.from('tx-CR\rtx-CRLF\r\ntx-None')]);

  const burst = 'serial data\n'.repeat(2000);
  await page.evaluate(text => window.trial.emitText(text), burst);
  await expect(output).toContainText('serial data');
  await expect(output).not.toContainText('private rx');
  await page.locator('.monitor-terminal').evaluate(el => el.scrollTo(0, 0));
  await expect(action('Jump to latest')).toBeVisible();
  await page.evaluate(() => window.trial.emitText('latest\n'));
  await expect(output).not.toContainText('latest');
  await action('Jump to latest').click();
  await expect(output).toContainText('latest');
  await action('Clear').click();
  await stop.click();
  const saving = page.waitForEvent('download');
  await action('Save recording').click();
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/^serial-.*\.log$/);
  expect(readFileSync(await file.path(), 'utf8')).toBe(
    '\x1b[32mBoot 1 ☃\x1b[0m <b>raw</b>\r\nprivate rx\r\n' + burst + 'latest\n',
  );
  await action('Discard recording').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard recording' }).click();
  await expect(action('Save recording')).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Record from start' })).not.toBeChecked();
  await nav('Session Log').click();
  await expect(page.locator('.log-output')).not.toContainText(/private rx|tx-CR|serial data/);
  expect(forbidden).toEqual([]);
});

test('Serial Monitor recalls drafts, saves only selected commands and highlights literal terms across ANSI colors', async ({ page }) => {
  const { action, forbidden, input, nav, output, start, stop } = await openMonitor(page, 'monitor-usb');
  await start.click();
  await expect(output).toContainText('Boot 1');
  await input.fill('private draft');
  await input.press('Enter');
  await input.fill('status');
  await action('Save locally').click();
  await input.press('ArrowUp');
  await expect(input).toHaveValue('private draft');
  await input.press('ArrowDown');
  await expect(input).toHaveValue('status');
  await action('Send status').click();
  await expect.poll(() => page.evaluate(() => window.trial.monitorTx)).toEqual([...Buffer.from('private draft\nstatus\n')]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('private draft');
  await page.getByRole('checkbox', { name: 'Timestamps' }).check();
  await page.getByRole('checkbox', { name: 'Plot numbers' }).check();
  await page.evaluate(() => window.trial.emitText('E\x1b[31mRR\x1b[0m <img>\nT=12,H=40\nT=13,H=39\n'));
  await expect(page.locator('.monitor-plot svg path')).toHaveCount(2);
  await expect(page.locator('.monitor-plot__legend')).toContainText('T 13');
  await page.getByPlaceholder('Filter output').fill('err | <img>');
  await expect(output.locator('.monitor-time')).toHaveText(/^\d\d:\d\d:\d\d\.\d{3}\s*$/);
  await expect(output.locator('.hit-0')).toHaveText(['E', 'RR']);
  await expect(output.locator('.ansi-fg-31 .hit-0')).toHaveText('RR');
  await expect(output.locator('.hit-1')).toHaveText('<img>');
  await expect(output.locator('img')).toHaveCount(0);
  await action('Remove status').click();
  expect(await page.evaluate(() => localStorage.getItem('espconnect-monitor-commands'))).toBeNull();
  await stop.click();
  await nav('Session Log').click();
  await expect(page.locator('.log-output')).not.toContainText(/private draft|T=13|<img>/);
  expect(forbidden).toEqual([]);
});

test('Serial Monitor reconnects to the same USB port only after opt-in and reset', async ({ page }) => {
  const { action, forbidden, input, output, start, status, stop } = await openMonitor(page, 'monitor-usb');
  const reconnect = page.getByRole('checkbox', { name: 'Reconnect to this USB port after reset' });
  await expect(reconnect).not.toBeChecked();
  await reconnect.check();
  await page.getByRole('checkbox', { name: 'Record from start' }).check();
  await start.click();
  await expect(output).toContainText('Boot 1');
  await input.fill('once');
  await input.press('Enter');
  await action('Reset').click();
  await expect(output).toContainText('Boot 2');
  await page.evaluate(() => window.trial.unplug());
  await expect(status).toHaveText('Waiting for USB');
  await expect(input).toBeDisabled();
  await page.evaluate(() => window.trial.replug());
  await expect(status).toHaveText('Live');
  await page.evaluate(() => window.trial.emitText('resumed\n'));
  await expect(output).toContainText('resumed');
  await stop.click();
  await expect(start).toBeEnabled();
  const { requests, opens, closes, monitorTx, monitorResets } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes, monitorResets]).toEqual([1, 3, 3, 2]);
  expect(monitorTx).toEqual([...Buffer.from('once\n')]);
  const saving = page.waitForEvent('download');
  await action('Save recording').click();
  const file = await saving;
  expect(readFileSync(await file.path(), 'utf8')).toMatch(/Boot 1.*Boot 2.*resumed/s);
  expect(forbidden).toEqual([]);
});

test('ESP8266 Serial Monitor releases the port before a new raw flash read', async ({ page }) => {
  const { forbidden, output, start, stop, nav } = await openMonitor(page, 'monitor-uart', undefined, 'ESP8266');
  await start.click();
  await expect(output).toContainText('Boot 1 ☃');
  await stop.click();
  await expect(start).toBeEnabled();
  await nav('Flash Tools').click();
  const backup = page.getByTestId('tool-backup-card');
  await backup.getByPlaceholder('0x0', { exact: true }).fill('0x10000');
  await backup.getByPlaceholder('0x100000').fill('176');
  const download = page.waitForEvent('download');
  await backup.getByRole('button', { name: 'Download Flash Region' }).click();
  await checkBinary(await download, 'manual_flash_region_0x10000_0xB0.bin', Buffer.alloc(176, 0xff));
  const { requests, opens, closes, baudRates, reads } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 3, 3]);
  expect(baudRates).toEqual([921600, 115200, 921600]);
  expect(reads).toEqual([[0x10000, 176]]);
  expect(forbidden).toEqual([]);
});

test('Serial Monitor retries a busy port and EOF on the same selection', async ({ page }) => {
  const { forbidden, output, start, status, stop } = await openMonitor(page, 'monitor-busy');
  const alert = page.locator('.monitor-alert');
  await start.click();
  await expect(alert).toContainText('The port is busy.');
  expect(await page.evaluate(() => window.trial.closes)).toBe(1);
  await start.click();
  await expect(output).toContainText('Boot 1 ☃');
  await expect(status).toHaveText('Live');
  await page.evaluate(() => window.trial.endStream());
  await expect(alert).toContainText('The serial stream ended.');
  await start.click();
  await expect(output).toContainText('Boot 2 ☃');
  await expect(alert).toBeHidden();
  await stop.click();
  await expect(start).toBeEnabled();
  const { requests, opens, closes, baudRates } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 3, 3]);
  expect(baudRates).toEqual([115200, 115200, 115200, 115200]);
  expect(forbidden).toEqual([]);
});

for (const action of ['unplug', 'disconnect'] as const) {
  test('Serial Monitor releases active streams on ' + action + ' and allows reconnect', async ({ page }) => {
    const { forbidden, output, start, status, nav } = await openMonitor(page, 'monitor-uart');
    await start.click();
    await expect(output).toContainText('Boot 1 ☃');
    await expect(status).toHaveText('Live');
    if (action === 'unplug') await page.evaluate(() => window.trial.unplug());
    else await page.getByTestId('disconnect-btn').click();
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.getByTestId('connection-recovery')).toHaveCount(0);
    await page.getByTestId('connect-btn').click();
    await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
    await nav('Serial Monitor').click();
    await expect(output).toHaveText('');
    await expect(start).toBeEnabled();
    const { opens, closes, requests, baudRates } = await page.evaluate(() => window.trial);
    expect([opens, closes, requests]).toEqual([3, 3, 2]);
    expect(baudRates).toEqual([921600, 115200, 921600]);
    expect(forbidden).toEqual([]);
  });
}

for (const fault of ['monitor-timeout-uart', 'monitor-swap'] as const) {
  test('Serial Monitor recovers from ' + fault + ' on the next inspection', async ({ page }) => {
    const { forbidden, output, start, stop, nav } = await openMonitor(page, fault);
    await start.click();
    await expect(output).toContainText('Boot 1 ☃');
    await stop.click();
    await nav('Apps').click();
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    const { commands, opens, closes } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([3, 3]);
    await expect(resetPrompt(page)).toBeHidden();
    expect(commands.slice(commands.lastIndexOf(0xe3) + 1))
      .toEqual(fault === 'monitor-timeout-uart' ? unansweredSync : [8, 0x14, 10, 10]);
    await page.getByTestId('connect-btn').click();
    await openApps(page);
    await expect(page.locator('.apps-tab__card')).toHaveCount(3);
    expect(await page.evaluate(() => [window.trial.requests, window.trial.opens, window.trial.closes]))
      .toEqual([2, 5, 5]);
    expect(forbidden).toEqual([]);
  });
}

test('Serial Monitor retires the selection if the port fails to close', async ({ page }) => {
  const { forbidden, output, start, stop } = await openMonitor(page, 'monitor-close-failed');
  await start.click();
  await expect(output).toContainText('Boot 1');
  await stop.click();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(page.getByText(/The serial port could not be released/)).toBeVisible();
  await page.getByTestId('connect-btn').click();
  await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
  await expect(page.getByTestId('disconnect-btn')).toBeEnabled();
  expect(await page.evaluate(() => [window.trial.requests, window.trial.opens, window.trial.closes]))
    .toEqual([2, 3, 3]);
  expect(forbidden).toEqual([]);
});

test('Serial Monitor can start after cancelling guided UART reset and reconnecting normally', async ({ page }) => {
  const forbidden = await connect(page, 'monitor-connect-timeout-uart');
  const prompt = await waitForUartReset(page, unansweredSync, 921600, 921600);
  await prompt.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  const cancelled = await page.evaluate(() => window.trial);
  expect(cancelled.closes).toBe(1);
  expect(cancelled.commands).toEqual(unansweredSync);
  await page.getByTestId('connect-btn').click();
  const { output, start, stop } = await selectMonitor(page);
  await expect(prompt).toBeHidden();
  expect(await page.evaluate(() => window.trial.commands.slice(5, 7))).toEqual([8, 0x14]);
  await start.click();
  await expect(output).toContainText('Boot 1');
  await stop.click();
  await expect(start).toBeEnabled();
  expect(await page.evaluate(() => [window.trial.requests, window.trial.opens, window.trial.closes]))
    .toEqual([2, 3, 3]);
  expect(forbidden).toEqual([]);
});

test('Serial Monitor can start after a busy Connect and a successful retry', async ({ page }) => {
  const forbidden = await connect(page, 'monitor-connect-busy');
  const dialog = page.getByRole('dialog').filter({ hasText: 'Port Busy' });
  await expect(dialog).toContainText('The serial port is busy.');
  await dialog.getByRole('button', { name: 'Got it' }).click();
  expect(await page.evaluate(() => [window.trial.opens, window.trial.closes])).toEqual([0, 0]);
  const recovery = page.getByTestId('connection-recovery');
  await recovery.locator('summary').click();
  await expect(recovery).not.toContainText(/BOOT|manual reset/i);
  await recovery.getByRole('button', { name: 'Retry connection' }).click();
  const { output, start, stop } = await selectMonitor(page);
  await start.click();
  await expect(output).toContainText('Boot 1 ☃');
  await stop.click();
  await expect(start).toBeEnabled();
  expect(await page.evaluate(() => [window.trial.requests, window.trial.opens, window.trial.closes]))
    .toEqual([2, 2, 2]);
  expect(forbidden).toEqual([]);
});

function nvsMenu(page: Page) {
  return page.locator('.app-drawer__list-item').filter({ hasText: 'NVS Inspector' });
}

async function openNvs(page: Page, target: TrialChip = 'ESP32-S3') {
  await expect(page.getByTestId('device-summary')).toContainText(target);
  expect(await page.evaluate(() => window.trial.reads)).toEqual([[0xc000, 3072]]);
  await nvsMenu(page).click();
  await expect.poll(() => page.evaluate(() => window.trial.opens)).toBe(2);
  const panel = page.locator('.nvs-inspector');
  await expect(panel.getByText('Experimental', { exact: true })).toHaveCount(0);
  const selector = panel.locator('.v-select').first();
  const read = panel.getByRole('button', { name: 'Read NVS' });
  return { panel, selector, read };
}

for (const transport of ['usb', 'uart'] as const) {
  test('automatically reads the first NVS partition and each new selection once over ' + transport, async ({ page }) => {
    const forbidden = await connect(page, `nvs-${transport}`);
    const { panel, selector, read } = await openNvs(page);
    await expect(selector).toContainText('settings');
    const rows = panel.locator('.nvs-inspector__table tbody tr');
    await expect(rows).toHaveCount(2);
    const title = rows.filter({ hasText: 'sample_title' });
    await expect(title).toContainText('lab_station');
    await expect(title).toContainText('North fixture');
    await expect(title).toContainText('OK');
    await expect(title).toContainText('p0:e2');
    await expect(rows.filter({ hasText: 'sample_count' })).toContainText('42');

    const filter = panel.getByRole('textbox', { name: 'Value preview' });
    await filter.fill('north');
    await expect(rows).toHaveCount(1);
    await expect(title).toBeVisible();
    await filter.fill('');
    await panel.getByRole('tab', { name: 'Pages' }).click();
    const pages = panel.locator('.nvs-inspector__pages-table');
    await expect(pages).toContainText('ACTIVE');
    await expect(pages.locator('.nvs-inspector__entry-cell')).toHaveCount(126);
    await panel.getByRole('tab', { name: 'Keys' }).click();

    const logMenu = page.getByRole('navigation').getByText('Session Log', { exact: true });
    await logMenu.click();
    await expect(page.locator('.log-output')).not.toContainText(/lab_station|sample_title|sample_count|North fixture/);
    await nvsMenu(page).click();
    await expect(title).toContainText('North fixture');
    await selector.click();
    await page.getByRole('option', { name: 'settings', exact: true }).click();
    await expect(title).toContainText('North fixture');
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);

    await read.click();
    await expect(title).toContainText('South fixture');
    await pauseReadAt(page, 0x313000);
    await selector.click();
    await page.getByRole('option', { name: 'factory_cal' }).click();
    await page.waitForFunction(() => Boolean(window.trial.resume));
    await expect(panel.locator('.nvs-inspector__summary')).toHaveCount(0);
    await expect(panel).not.toContainText('South fixture');
    await resumeRead(page);
    await expect(title).toContainText('Factory fixture');
    await logMenu.click();
    await nvsMenu(page).click();
    await expect(selector).toContainText('factory_cal');
    await expect(title).toContainText('Factory fixture');

    const { requests, opens, closes, commands, reads, baudRates } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 4, 4]);
    expect(baudRates).toEqual(Array(4).fill(transport === 'usb' ? 115200 : 921600));
    expect(commands.filter(op => op === 0xe9)).toHaveLength(1);
    expect(commands.filter(op => op === 6)).toHaveLength(4);
    expect(reads).toEqual([
      [0xc000, 3072],
      [0xc000, 3072], [0x312000, 3072], [0x312c00, 1024],
      [0xc000, 3072], [0x312000, 3072], [0x312c00, 1024],
      [0xc000, 3072], [0x313000, 3072], [0x313c00, 1024],
    ]);
    expect(forbidden).toEqual([]);
  });
}

test('loads only the tab still visible when Apps releases the port', async ({ page }) => {
  await connect(page, 'lfs-usb');
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
  await pauseReadAt(page, 0x10000);
  await openApps(page);
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await nvsMenu(page).click();
  await expect(page.getByRole('button', { name: 'Read NVS' })).toBeDisabled();
  await filesystemMenu(page, 'LittleFS').click();
  await expect(page.getByRole('button', { name: 'Read', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => window.trial.opens)).toBe(2);

  await resumeRead(page);
  await expect(page.locator('.filesystem-table')).toContainText('hello.txt');
  const { reads, opens, closes } = await page.evaluate(() => window.trial);
  expect([opens, closes]).toEqual([3, 3]);
  expect(reads.some(([offset]) => offset === 0x310000)).toBe(false);
});

test('withholds damaged and unsupported NVS, handles a blank page and recovers', async ({ page }) => {
  await connect(page, 'nvs-format');
  const { panel, read } = await openNvs(page);
  await expect(panel).toContainText('North fixture');
  for (const error of ['could be encrypted or damaged', 'integrity checks failed', 'format is unsupported']) {
    await read.click();
    await expect(panel).toContainText(error);
    await expect(panel.locator('.nvs-inspector__summary')).toHaveCount(0);
    await expect(panel).not.toContainText(/lab_station|sample_title|North fixture|South fixture/);
    await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
  }

  await read.click();
  await expect(panel.locator('.nvs-inspector__pages-table')).toContainText('UNINITIALIZED');
  await expect(panel.locator('.nvs-inspector__summary')).not.toContainText('NVS v');
  await expect(panel.locator('.nvs-inspector__entry-cell--empty')).toHaveCount(126);
  await read.click();
  await expect(panel).toContainText('South fixture');
  expect(await page.evaluate(() => [window.trial.requests, window.trial.opens])).toEqual([1, 7]);
});

test('prevents competing Apps reads and cancels a pending NVS read on Disconnect', async ({ page }) => {
  await connect(page, 'nvs-pause');
  const { selector, read } = await openNvs(page);
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(read).toBeDisabled();
  await expect(selector.locator('.v-field')).toHaveClass(/v-field--disabled/);
  await expect(page.locator('.app-drawer__list-item').filter({ hasText: 'Apps' }))
    .toHaveClass(/v-list-item--disabled/);
  await page.getByTestId('disconnect-btn').click();
  await page.evaluate(() => window.trial.resume!());
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect(page.locator('.nvs-inspector')).toHaveCount(0);
  const { reads, opens, closes } = await page.evaluate(() => window.trial);
  expect(reads.at(-1)).toEqual([0x312000, 3072]);
  expect([opens, closes]).toEqual([2, 2]);
});

test('keeps NVS disabled for a table with only encrypted NVS and key storage', async ({ page }) => {
  await connect(page, 'nvs-protected');
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
  await expect(nvsMenu(page)).toHaveClass(/v-list-item--disabled/);
  expect(await page.evaluate(() => window.trial.reads)).toEqual([[0xc000, 3072]]);
});

for (const scenario of ['nvs-changed', 'nvs-unplug'] as const) {
  test('discards NVS results on ' + scenario, async ({ page }) => {
    const forbidden = await connect(page, scenario);
    await openNvs(page);
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.locator('.nvs-inspector__table')).toHaveCount(0);
    const { requests, opens, closes, reads } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 2, 2]);
    expect(reads).toEqual([
      [0xc000, 3072], [0xc000, 3072],
      ...(scenario === 'nvs-unplug' ? [[0x312000, 3072]] : []),
    ]);
    expect(forbidden).toEqual([]);
  });
}

type BrowserFs = 'LittleFS' | 'FATFS' | 'SPIFFS';

function filesystemMenu(page: Page, fs: BrowserFs) {
  return page.locator('.app-drawer__list-item').filter({ hasText: fs + ' Tools' });
}

async function openFilesystem(page: Page, fs: BrowserFs, target: TrialChip = 'ESP32-S3', opensBeforeRead = 1) {
  // The first concurrent connections also load the trial and its filesystem decoders.
  await expect(page.getByTestId('device-summary')).toContainText(target, { timeout: 15000 });
  expect(await page.evaluate(() => window.trial.opens)).toBe(opensBeforeRead);
  await filesystemMenu(page, fs).click();
  await expect.poll(() => page.evaluate(() => window.trial.opens)).toBe(opensBeforeRead + 1);
  // Both panels can be visible during Vuetify's transition between filesystem tools.
  const panel = page.locator('.v-window-item--active .filesystem-manager');
  const tabs = panel.getByTestId('partition-tab');
  const read = panel.getByRole('button', { name: 'Read', exact: true });
  await expect(tabs.first()).toHaveText({ LittleFS: 'spiffs', FATFS: 'fat12', SPIFFS: 'littlefs' }[fs]);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toContainText(fs + ' Partitions');
  return { panel, tabs, read, table: panel.locator('.filesystem-table') };
}

// Compare the covered ranges independent of command ordering or transfer chunk size.
function ranges(parts: [number, number][]) {
  const result: [number, number][] = [];
  for (const [offset, length] of parts.sort(([a], [b]) => a - b)) {
    const last = result.at(-1);
    if (last && last[0] + last[1] === offset) last[1] += length;
    else result.push([offset, length]);
  }
  return result;
}

const cp2102Bridge: BridgeFixture = { info: { usbVendorId: 0x10c4, usbProductId: 0xea60 }, transferRate: 921600 };

async function openFlashTools(page: Page, scenario: Scenario, target: TrialChip = 'ESP32-S3', bridge?: BridgeFixture) {
  const forbidden = await connect(page, scenario, undefined, target, { bridge });
  await expect(page.getByTestId('device-summary')).toContainText(target);
  await page.getByText('Flash Tools', { exact: true }).click();
  const backup = page.getByTestId('tool-backup-card');
  const integrity = page.getByTestId('tool-integrity-card');
  const compute = integrity.getByTestId('tool-integrity-run');
  const files: Download[] = [];
  page.on('download', file => files.push(file));
  await expect(backup).toBeVisible();
  return { backup, integrity, compute, forbidden, files };
}

async function selectFlashPartition(page: Page, card: Locator, name = 'settings') {
  await card.locator('.v-select').click();
  const menu = page.getByRole('listbox', { name: 'Partition', exact: true });
  await expect(menu).toBeVisible();
  // The large-flash fixture's last partition starts beyond the virtualized list.
  if (name === 'spiffs') await page.keyboard.press('End');
  await menu.getByRole('option', { name }).click();
}

async function checkBinary(file: Download, name: string, bytes: Buffer) {
  expect(file.suggestedFilename()).toBe(name);
  expect(readFileSync(await file.path()).equals(bytes), name).toBe(true);
}

test('Flash Tools compares a local partition image without downloads or writes', async ({ page }) => {
  const { backup, files } = await openFlashTools(page, 'flash-erase');
  await selectFlashPartition(page, backup);
  const bytes = flashImage().subarray(0xd000, 0xe000);
  for (const same of [true, false]) {
    await backup.getByTestId('compare-partition').click();
    const dialog = page.getByRole('dialog');
    const input = dialog.getByTestId('compare-file').locator('input[type=file]');
    const button = dialog.getByRole('button', { name: 'Compare image' });
    await input.setInputFiles({ name: 'short.bin', mimeType: 'application/octet-stream', buffer: bytes.subarray(1) });
    await expect(button).toBeDisabled();
    const buffer = Buffer.from(bytes);
    if (!same) buffer[0] ^= 1;
    await input.setInputFiles({ name: 'copy.bin', mimeType: 'application/octet-stream', buffer });
    await button.click();
    await expect(backup).toContainText(same ? 'Image matches' : 'Image differs');
  }
  expect(files).toHaveLength(0);
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
});

test('Flash Tools exports one ZIP and previews a multi-partition change without writing', async ({ page }) => {
  const { backup, files, forbidden } = await openFlashTools(page, 'flash-erase');
  await expect(backup.getByRole('button', { name: 'Erase Entire Flash' })).toBeHidden();
  await backup.getByTestId('tool-backup-archive').click();
  await expect.poll(() => files.length).toBe(1);
  expect(files[0].suggestedFilename()).toBe('partitions.zip');
  const archive = readFileSync(await files[0].path());
  expect(archive.readUInt32LE()).toBe(0x04034b50);
  expect(archive.includes('partitions.csv')).toBe(true);
  await page.getByTestId('download-history').click();
  await expect(page.getByText('partitions.zip', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(archive.includes('0xD000_settings.bin')).toBe(true);
  expect(archive.includes(flashImage().subarray(0xd000, 0xe000))).toBe(true);
  const program = await selectBinary(page, Buffer.alloc(0x5000), '0xD000');
  await program.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('0xD000 – 0x11FFF');
  await expect(dialog).toContainText('settings (0xD000)');
  await expect(dialog).toContainText('calibration (0x11000)');
  await expect(dialog.getByTestId('impact-preserved')).toContainText('Bootloader, Partition Table');
  await expect(dialog.getByTestId('impact-replaced')).toContainText('settings, calibration');
  await expect(dialog).not.toContainText('Bootloader (0x0)');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByTestId('flash-erase-first').locator('input').check();
  await program.click();
  await expect(dialog).toContainText('0x0 – 0x1FFFF');
  await expect(dialog).toContainText('Bootloader (0x0)');
  await expect(dialog.getByTestId('impact-erased')).toContainText('Bootloader, Partition Table');
  await expect(dialog.getByTestId('impact-preserved')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('Flash Tools downloads selected, all and used ranges and hashes a partition in one UART session per action', async ({ page }) => {
  const { backup, integrity, compute, files, forbidden } = await openFlashTools(page, 'flash-uart');
  const image = flashImage();
  const settings = image.subarray(0xd000, 0xe000);
  let prior = await page.evaluate(() => window.trial.reads.length);
  async function checkGuardedReads(expected: [number, number][]) {
    const reads = await page.evaluate(() => window.trial.reads);
    expect(reads[prior]).toEqual([0xc000, 3072]); // Verify the layout before each table-based action.
    expect(ranges(reads.slice(prior + 1))).toEqual(expected);
    prior = reads.length;
  }
  await selectFlashPartition(page, backup);
  await expect(backup.getByPlaceholder('0x0', { exact: true })).toHaveValue('0xD000');
  await expect(backup.getByPlaceholder('0x100000')).toHaveValue('0x1000');
  await backup.getByTestId('tool-erase-toggle').click();
  for (const name of ['Erase Selected Partition', 'Erase Flash Region', 'Erase Entire Flash']) {
    await expect(backup.getByRole('button', { name, exact: true })).toBeEnabled();
  }
  await expect(page.getByTestId('flash-program')).toBeDisabled();
  await expect(page.getByTestId('register-address-input').locator('input')).toBeEnabled();
  await selectBaud(page, 460800);
  await backup.getByRole('button', { name: 'Download Selected Partition' }).click();
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(page.getByRole('dialog').locator('.progress-dialog__label')).toContainText('460,800 bps');
  await resumeRead(page);
  await expect.poll(() => files.length).toBe(1);
  await expect(backup).toContainText('460,800 bps');
  await checkBinary(files[0], 'settings_0xD000.bin', settings);
  await checkGuardedReads([[0xd000, 0x1000]]);
  expect(await page.evaluate(() => window.trial.commands.slice(-3))).toEqual([0xe3, 0xed, 0xed]);

  await backup.getByRole('button', { name: 'Download All Partitions' }).click();
  await expect.poll(() => files.length).toBe(5);
  await checkGuardedReads([[0, 0xe000], [0x11000, 0x1000]]);
  const all = new Map(files.slice(1).map(file => [file.suggestedFilename(), file]));
  for (const [name, bytes] of [
    ['Bootloader_0x0.bin', image.subarray(0, 0xc000)],
    ['Partition_Table_0xC000.bin', image.subarray(0xc000, 0xd000)],
    ['settings_0xD000.bin', settings],
    ['calibration_0x11000.bin', image.subarray(0x11000, 0x12000)],
  ] as const) {
    expect(all.has(name), name).toBe(true);
    await checkBinary(all.get(name)!, name, bytes);
  }
  await backup.getByRole('button', { name: 'Download used range' }).click();
  await expect.poll(() => files.length).toBe(6);
  await checkBinary(files[5], 'used_flash_0x0.bin', image.subarray(0, 0x12000));
  await checkGuardedReads([[0, 0x12000]]);

  await selectBaud(page, 1500000);
  await selectFlashPartition(page, integrity);
  await compute.click();
  await expect(integrity.locator('code')).toHaveText(createHash('md5').update(settings).digest('hex'));
  await selectBaud(page, 115200);
  // A new preference must not change the labels on previous results.
  await expect(backup).toContainText('460,800 bps');
  await expect(integrity).toContainText('1,500,000 bps');
  await checkGuardedReads([]); // Only the on-board checksum command touches the target.
  const { requests, opens, closes, commands, hashes, baudRates } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 5, 5]);
  expect(baudRates).toEqual([921600, 460800, 460800, 460800, 1500000]);
  expect(commands.filter(op => op === 6)).toHaveLength(5);
  expect(hashes).toEqual([[0xd000, 4096]]);
  expect(forbidden).toEqual([]);
});

test('ESP8266 Flash Tools read raw bytes, back up and hash without partition discovery or a writer', async ({ page }) => {
  const { backup, integrity, compute, files, forbidden } = await openFlashTools(page, 'flash-esp8266-uart', 'ESP8266');
  // This synthetic chip contains an ESP-IDF table. The ESP8266 path must never look for it.
  const image = flashImage();
  const region = image.subarray(0xd000, 0xe000);
  await expect(page.getByText(/Flash Tools on ESP8266/)).toBeVisible();
  await expect(page.getByTestId('tool-register-card')).toHaveCount(0);
  await expect(page.getByTestId('flash-program')).toBeDisabled();
  await backup.getByTestId('tool-erase-toggle').click();
  await expect(backup.getByRole('button', { name: 'Erase Entire Flash' })).toBeDisabled();
  for (const card of [backup, integrity]) {
    await expect(card.locator('.v-select')).toHaveCount(0);
    await card.getByPlaceholder('0x0', { exact: true }).fill('0xD000');
    await card.getByPlaceholder('0x100000').fill('4096');
  }
  await backup.getByRole('button', { name: 'Download Flash Region' }).click();
  await expect.poll(() => files.length).toBe(1);
  await checkBinary(files[0], 'manual_flash_region_0xD000_0x1000.bin', region);
  await compute.click();
  await expect(integrity.locator('code')).toHaveText(createHash('md5').update(region).digest('hex'));
  await backup.getByTestId('tool-backup-full').click();
  await expect.poll(() => files.length).toBe(2);
  await checkBinary(files[1], 'flash_0x0_0x20000.bin', image);
  const { commands, reads, hashes, mutations, opens, closes } = await page.evaluate(() => window.trial);
  expect([opens, closes]).toEqual([4, 4]);
  expect(commands.filter(op => [0x14, 0x0d, 0xe1, 0xe4, 0xe9, 0xeb].includes(op))).toEqual([]);
  expect(commands.filter(op => op === 0xec)).toHaveLength(4);
  expect(commands).not.toContain(0xed);
  const first = reads.findIndex(([offset]) => offset === 0);
  const second = reads.findIndex(([offset], i) => i > first && offset === 0);
  expect(ranges(reads.slice(0, first))).toEqual([[0xd000, region.length]]);
  expect(ranges(reads.slice(first, second))).toEqual([[0, image.length]]);
  expect(ranges(reads.slice(second))).toEqual([[0, image.length]]);
  expect(hashes).toEqual([[0xd000, region.length]]);
  expect(mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('Flash Tools checks bounds, reads an unaligned region, hashes and backs up the entire chip without a table', async ({ page }) => {
  const { backup, integrity, compute, files, forbidden } = await openFlashTools(page, 'flash-blank');
  const image = flashImage(true);
  const tail = image.subarray(0x1f0db);
  const region = backup.getByRole('button', { name: 'Download Flash Region' });
  for (const [card, button] of [[backup, region], [integrity, compute]]) {
    await expect(card.locator('.v-select')).toHaveCount(0);
    await card.getByPlaceholder('0x0', { exact: true }).fill('0x1F0DB');
    const length = card.getByPlaceholder('0x100000');
    for (const invalid of ['0', '10x', String(tail.length + 1)]) {
      await length.fill(invalid);
      await button.click();
      await expect(card).toContainText('Enter a valid offset and a positive length within flash.');
    }
    await length.fill(String(tail.length));
  }
  expect(await page.evaluate(() => window.trial.opens)).toBe(1);
  await expect(page.getByTestId('baud-select')).toContainText('921600');
  await region.click();
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(page.getByRole('dialog').locator('.progress-dialog__label'))
    .toHaveText('Reading 0x1F0DB via USB Serial/JTAG - 3,072 of 3,877 bytes');
  await resumeRead(page);
  await expect.poll(() => files.length).toBe(1);
  await checkBinary(files[0], 'manual_flash_region_0x1F0DB_0xF25.bin', tail);
  await expect(backup).toContainText('USB Serial/JTAG');
  await compute.click();
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(page.getByRole('dialog').locator('.progress-dialog__label')).toContainText('USB Serial/JTAG');
  await resumeRead(page);
  await expect(integrity.locator('code')).toHaveText(createHash('md5').update(tail).digest('hex'));
  await expect(integrity).toContainText('USB Serial/JTAG');
  await integrity.getByPlaceholder('0x100000').fill('16');
  await expect(integrity.locator('code')).toHaveCount(0);
  const prior = await page.evaluate(() => window.trial.reads);
  expect(ranges(prior)).toEqual([[0x1f0db, tail.length]]);
  await backup.getByTestId('tool-backup-full').click();
  await expect.poll(() => files.length).toBe(2);
  await checkBinary(files[1], 'flash_0x0_0x20000.bin', image);
  const { requests, opens, closes, reads, hashes, commands } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 4, 4]);
  expect(hashes).toEqual([[0x1f0db, tail.length]]);
  const passes = reads.slice(prior.length);
  const second = passes.findIndex(([at], i) => i > 0 && at === 0);
  expect(second).toBeGreaterThan(0);
  expect(ranges(passes.slice(0, second))).toEqual([[0, image.length]]);
  expect(ranges(passes.slice(second))).toEqual([[0, image.length]]);
  expect(commands.filter(op => op === 0xed)).toHaveLength(reads.length);
  expect(forbidden).toEqual([]);
});

for (const model of additionalChips) {
  const { name, target } = model;
  const classic = target === 'ESP32';
  for (const transport of classic ? ['CH340 UART'] : ['USB', 'CH343 UART']) {
    test('Flash Tools on ' + name + ' over ' + transport + ' restarts the whole partition after a bad CRC', async ({ page }) => {
      const native = transport === 'USB';
      const scenario = native ? 'flash-transient-crc' : 'flash-transient-crc-uart';
      const { backup, files, forbidden } = await openFlashTools(page, scenario, target);
      await selectFlashPartition(page, backup);
      await backup.getByRole('button', { name: 'Download Selected Partition' }).click();
      await expect.poll(() => files.length).toBe(1);
      await checkBinary(files[0], 'settings_0xD000.bin', flashImage().subarray(0xd000, 0xe000));
      const { requests, opens, closes, baudRates, uploads, commands, reads, mutations } = await page.evaluate(() => window.trial);
      expect([requests, opens, closes]).toEqual([1, 3, 3]);
      expect(baudRates).toEqual(Array(3).fill(classic ? ch340Rates : [native ? 115200 : 921600]).flat());
      const firmware = native && 'usb' in model ? model.usb : model.uart;
      expect(uploads).toEqual(Array(3).fill(firmware.segments.map(segment => [...segment.data])).flat());
      expect(commands.filter(op => op === 0x14)).toHaveLength(classic ? 1 : 3);
      if (classic) {
        const handshake = ch340Handshake(false);
        expect(commands.slice(commands.lastIndexOf(8)).slice(0, handshake.length)).toEqual(handshake);
      }
      expect(commands.filter(op => op === 0xe2)).toHaveLength(3);
      // Connect discovers the table. Every download validates it before reading either chunk.
      const attempt = [[0xc000, 3072], [0xd000, 3072], [0xdc00, 1024]];
      expect(reads).toEqual([[0xc000, 3072], ...attempt, ...attempt]);
      expect(commands.filter(op => op === 0xe3 || op === 0xed)).toEqual([0xe3, 0xe3, 0xed, 0xed, 0xe3, 0xed, 0xed]);
      expect(mutations).toEqual([]);
      expect(forbidden).toEqual([]);
    });
  }
}

test('Flash Tools rejects a replacement classic ESP32 on a CRC retry before uploading again', async ({ page }) => {
  const { backup, files, forbidden } = await openFlashTools(page, 'flash-transient-crc-swap-uart', 'ESP32', cp2102Bridge);
  await selectFlashPartition(page, backup);
  await backup.getByRole('button', { name: 'Download Selected Partition' }).click();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  const { requests, opens, closes, baudRates, closedRates, reads, commands, mutations } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 3, 3]);
  expect(baudRates).toEqual([...cp2102Rates, ...cp2102Rates, 115200]);
  expect(closedRates).toEqual(baudRates);
  expect(commands.slice(commands.lastIndexOf(8))).toEqual([8, ...classicIdentity.map(() => 10)]);
  expect(reads).toEqual([[0xc000, 3072], [0xc000, 3072], [0xd000, 3072], [0xdc00, 1024]]);
  expect(files).toHaveLength(0);
  expect(mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

for (const [name, target] of [['H2', 'ESP32-H2'], ['classic ESP32', 'ESP32']] as const) {
  test('Flash Tools restarts both ' + name + ' UART backup passes after corruption in the second pass', async ({ page }) => {
    const classic = target === 'ESP32';
    const { backup, files, forbidden } = await openFlashTools(page, 'flash-second-pass-crc-uart', target,
      classic ? cp2102Bridge : undefined);
    const image = flashImage();
    await backup.getByTestId('tool-backup-full').click();
    await expect.poll(() => files.length).toBe(1);
    await checkBinary(files[0], 'flash_0x0_0x20000.bin', image);
    const { requests, opens, closes, baudRates, closedRates, reads, commands, mutations } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 3, 3]);
    expect(baudRates).toEqual(Array(3).fill(classic ? cp2102Rates : [921600]).flat());
    expect(closedRates).toEqual(baudRates);
    expect(commands.filter(op => op === 0x14)).toHaveLength(classic ? 1 : 3);
    expect(commands.filter(op => op === 6)).toHaveLength(3);
    expect(commands.filter(op => op === 0xe3)).toHaveLength(1); // Initial partition discovery only.
    expect(commands.filter(op => op === 0xed)).toHaveLength(reads.length - 1);
    const starts = reads.flatMap(([at], i) => at === 0 ? [i] : []);
    expect(starts).toHaveLength(4);
    const pass = reads.slice(starts[0], starts[1]);
    expect(ranges([...pass])).toEqual([[0, image.length]]);
    // The successor to the damaged packet is already queued. Discard it along with the first pass.
    expect(reads.slice(starts[1], starts[2])).toEqual(pass.slice(0, 3));
    expect(reads.slice(starts[2])).toEqual([...pass, ...pass]);
    expect(mutations).toEqual([]);
    expect(forbidden).toEqual([]);
    await page.getByText('Session Log', { exact: true }).click();
    await expect(page.locator('.log-output')).toContainText('Read verification failed. Reconnecting once');
  });
}

async function checkCancelledFlashBatch(page: Page, target: Exclude<TrialChip, 'ESP8266'>) {
  const { backup, integrity, compute, files } = await openFlashTools(page, 'flash-pause-uart', target,
    target === 'ESP32' ? cp2102Bridge : undefined);
  await backup.getByRole('button', { name: 'Download All Partitions' }).click();
  await page.waitForFunction(() => Boolean(window.trial.resume));
  const dialog = page.getByRole('dialog');
  const stop = dialog.getByRole('button', { name: 'Stop' });
  await expect(dialog).toContainText('Flash download in progress');
  await expect(dialog.locator('.progress-dialog__label')).toContainText('921,600 bps');
  await expect(dialog.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /[1-9]/);
  await page.waitForFunction(() => window.trial.reads.at(-1)?.[0] === 0xdc00);
  expect(await page.evaluate(() => window.trial.commands.slice(-2))).toEqual([0xed, 0xed]);
  await expect(page.getByTestId('baud-select').locator('.v-field')).toHaveClass(/v-field--disabled/);
  await expect(compute).toBeDisabled();
  await stop.click();
  await expect(stop).toBeDisabled();
  // Neither queued reply arrives. The receive deadline lets cancellation close the port.
  await expect(backup).toContainText('Download cancelled. · 921,600 bps');
  expect(await page.evaluate(() => Boolean(window.trial.resume))).toBe(false);
  expect(await page.evaluate(() => window.trial.reads.at(-1))).toEqual([0xdc00, 1024]);

  await selectFlashPartition(page, integrity);
  await compute.click();
  await page.waitForFunction(() => window.trial.hashes.length === 1);
  await expect(dialog).toContainText('Flash Integrity');
  await expect(dialog.locator('.progress-dialog__label')).toContainText('921,600 bps');
  await expect(backup.getByTestId('tool-backup-full')).toBeDisabled();
  await stop.click();
  await expect(integrity).toContainText('MD5 calculation cancelled. · 921,600 bps');
  await compute.click();
  const digest = createHash('md5').update(flashImage().subarray(0xd000, 0xe000)).digest('hex');
  await expect(integrity.locator('code')).toHaveText(digest);
  const { requests, opens, closes, hashes } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 4, 4]);
  expect(hashes).toEqual([[0xd000, 4096], [0xd000, 4096]]);
  expect(files).toHaveLength(0);
}

for (const { name: chip, target } of [{ name: 'S3', target: 'ESP32-S3' }, ...additionalChips] as const) {
  test('Flash Tools stops a batch without partial files, cancels MD5 and reuses the same port on ' + chip,
    async ({ page }) => checkCancelledFlashBatch(page, target));

  test('Flash Tools retries a bad ' + chip + ' read CRC once in a fresh session and saves no corrupt backup', async ({ page }) => {
    const { backup, files, forbidden } = await openFlashTools(page, 'flash-bad-crc', target);
    await backup.getByTestId('tool-backup-full').click();
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    const { requests, opens, closes, reads, commands, mutations } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 3, 3]);
    expect(commands.filter(op => op === 6)).toHaveLength(3);
    expect(commands.filter(op => op === 0xed)).toHaveLength(4);
    expect(reads.filter(([at]) => at === 0)).toHaveLength(2);
    expect(files).toHaveLength(0);
    expect(mutations).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

for (const scenario of ['changed-board', 'changed-flash', 'changed-table', 'flash-mismatch'] as const) {
  test('Flash Tools discards the session and saves nothing on ' + scenario, async ({ page }) => {
    const { backup, integrity, compute, files } = await openFlashTools(page, scenario);
    if (scenario === 'changed-table') {
      await selectFlashPartition(page, integrity, 'otadata');
      await compute.click();
    } else {
      await backup.getByTestId('tool-backup-full').click();
    }
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    const { opens, closes, reads, hashes } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([2, 2]);
    expect(hashes).toEqual([]);
    if (scenario === 'changed-table') expect(reads).toEqual([[0xc000, 3072], [0xc000, 3072]]);
    else if (scenario === 'flash-mismatch') expect(reads.filter(([at]) => at === 0)).toHaveLength(2);
    else expect(reads).toEqual([[0xc000, 3072]]);
    expect(files).toHaveLength(0);
  });
}

async function selectBinary(page: Page, buffer: Buffer, offset: string) {
  await page.getByTestId('firmware-input').locator('input[type=file]').setInputFiles({
    name: 'fixture.bin', mimeType: 'application/octet-stream', buffer,
  });
  const field = page.getByTestId('flash-offset-input').locator('input');
  if (await field.isEnabled()) await field.fill(offset);
  else await expect(field).toHaveValue(offset);
  return page.getByTestId('flash-program');
}

async function confirmMutation(page: Page, button: Locator, name: string) {
  if (name === 'Erase Flash' && !(await button.isVisible())) await page.getByTestId('tool-erase-toggle').click();
  await button.click();
  if (['Flash Firmware', 'Erase Flash', 'Restore Entire Flash'].includes(name)) {
    await expect(page.getByRole('dialog')).toContainText('Affected flash');
  }
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
}

// Read through the normal inspector again so we check all preserved and erased bytes.
async function checkChip(page: Page, expected: Buffer) {
  const file = page.waitForEvent('download');
  await page.getByTestId('tool-backup-full').click();
  await checkBinary(await file, 'flash_0x0_0x20000.bin', expected);
}

for (const scenario of ['flash-erase', 'flash-corrupt'] as const) {
  test('Flash programming checks a complete batch and verifies each sector once on ' + scenario, async ({ page }) => {
    const { forbidden } = await openFlashTools(page, scenario);
    const first = Buffer.alloc(37, 21);
    const second = Buffer.alloc(49, 146);
    await page.getByTestId('firmware-input').locator('input[type=file]').setInputFiles([
      { name: 'first.bin', mimeType: 'application/octet-stream', buffer: first },
      { name: 'second.bin', mimeType: 'application/octet-stream', buffer: second },
    ]);
    const program = page.getByTestId('flash-program');
    await expect(program).toBeDisabled();
    await expect(page.getByTestId('flash-erase-first')).toHaveCount(0);
    await page.getByTestId('batch-offset-0').locator('input').fill('0xD000');
    const target = page.getByTestId('batch-offset-1').locator('input');
    await target.fill('0xD100');
    await expect(page.getByTestId('firmware-preview')).toContainText('same 4 KiB sector');
    await expect(program).toBeDisabled();
    await target.fill('0x11000');
    await program.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('flash-impact-map')).toBeVisible();
    await expect(dialog.getByTestId('impact-partial')).toContainText('settings');
    await expect(dialog.getByTestId('impact-preserved')).toBeVisible();
    await expect(dialog).toContainText('first.bin');
    await expect(dialog).toContainText('second.bin');
    await expect(dialog).toContainText('settings (0xD000)');
    await expect(dialog).toContainText('calibration (0x11000)');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(await page.evaluate(() => window.trial.opens)).toBe(1);
    expect(forbidden).toEqual([]);
    await confirmMutation(page, program, 'Flash 2 files');
    if (scenario === 'flash-corrupt') {
      await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
      const { opens, mutations } = await page.evaluate(() => window.trial);
      expect(opens).toBe(2);
      expect(mutations.map(([, at]) => at)).toEqual([0x11000, 0x11000]);
      return;
    }
    await expect(page.getByTestId('program-status')).toContainText('Verified');
    const { opens, mutations } = await page.evaluate(() => window.trial);
    expect(opens).toBe(3); // One connection, one verified batch and one refresh.
    expect(mutations.filter(([op]) => op === 0xe5).map(([, at]) => at)).toEqual([0x11000, 0xd000]);
    const expected = flashImage();
    first.copy(expected, 0xd000);
    second.copy(expected, 0x11000);
    await checkChip(page, expected);
  });
}

test('Rejects a short table and a wrong-chip header at a manual offset on blank flash', async ({ page }) => {
  const { forbidden } = await openFlashTools(page, 'flash-blank');
  const table = Buffer.alloc(3072, 0xff);
  table.fill(0, 0, 32);
  table.writeUInt16LE(0x50aa);
  table.writeUInt32LE(0x10000, 4);
  table.writeUInt32LE(0x10000, 8);
  const program = await selectBinary(page, table.subarray(0, 32), '0x8000');
  await expect(page.getByTestId('firmware-preview')).toContainText('Check the partition table');
  await expect(program).toBeDisabled();

  await selectBinary(page, table, '0x8000');
  await expect(page.getByTestId('firmware-preview')).toContainText('Partition table');
  await expect(program).toBeEnabled();
  const image = Buffer.alloc(512);
  image.set([0xe9, 1]);
  image.writeUInt16LE(5, 12); // ESP32-C3 header without an application descriptor.
  image.writeUInt32LE(256, 28);
  await selectBinary(page, image, '0x10000');
  await expect(page.getByTestId('firmware-preview')).toContainText('a different chip');
  await confirmMutation(page, program, 'Flash Firmware');
  await expect(page.getByTestId('program-status')).toContainText(/firmware targets a different chip/i);
  const snapshot = await page.evaluate(() => window.trial);
  expect(snapshot.opens).toBe(1);
  expect(snapshot.mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('Flash programming preserves both edges, uses raw and compressed sectors and refreshes on UART', async ({ page }) => {
  const { integrity, compute, forbidden } = await openFlashTools(page, 'flash-program-uart');
  await selectFlashPartition(page, integrity);
  await compute.click();
  await expect(integrity.locator('code')).toBeVisible();
  await selectBaud(page, 460800);

  const expected = flashImage();
  const bytes = Buffer.alloc(64 + 8192 + 20, 0xc0);
  // The first complete sector is incompressible. The second is one repeated byte.
  for (let i = 0, x = 17; i < 4096; i++) {
    x = Math.imul(x, 1664525) + 1013904223;
    bytes[64 + i] = x >>> 24;
  }
  bytes.copy(expected, 0x13fc0);
  const program = await selectBinary(page, bytes, '0x13FC0');
  const offset = page.getByTestId('flash-offset-input').locator('input');
  const dialog = page.getByRole('dialog');
  for (const invalid of ['0x13FC0x', '0x1F000']) {
    await offset.fill(invalid);
    await program.click();
    await expect(page.getByTestId('program-status')).toBeVisible();
    await expect(dialog).toBeHidden();
  }
  await offset.fill('0x13FC0');
  await program.click();
  await expect(dialog).toContainText(/0x13FC0/i);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => window.trial.opens)).toBe(2);
  expect(forbidden).toEqual([]); // Even opening the confirmation must not fetch the writer.
  await confirmMutation(page, program, 'Flash Firmware');
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(dialog).toContainText('460,800 bps');
  await resumeRead(page);
  await expect(page.getByTestId('program-status')).toContainText(/Verified.*460,800 bps/);
  await expect(integrity.locator('code')).toHaveCount(0);
  const { requests, opens, closes, baudRates, commands, reads, mutations } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 4, 4]); // Connect, MD5, writer, refresh.
  expect(baudRates).toEqual([921600, 921600, 460800, 460800]);
  expect(commands.filter(op => op === 0xe9)).toHaveLength(2);
  expect(reads.filter(([at]) => at === 0xc000)).toHaveLength(4);
  expect(mutations.filter(([op]) => op === 0xe5).map(([, at]) => at)).toEqual([0x13000, 0x14000, 0x15000, 0x16000]);
  expect(mutations).toContainEqual([0xe6, 0x14000]);
  expect(mutations).toContainEqual([0xe7, 0x15000]);
  await checkChip(page, expected);
});

test('32 MiB UART flash on ESP32-S3 supports backup, MD5, write and erase across 16 MiB', async ({ page }) => {
  const { backup, integrity, compute, files, forbidden } = await openFlashTools(page, 'flash-32-uart');
  // Exercise the actual two-pass backup plan but stop before transferring a full test image.
  await pauseReadAt(page, 3072);
  await backup.getByTestId('tool-backup-full').click();
  await page.waitForFunction(() => Boolean(window.trial.resume));
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('3,072 of 67,108,864 bytes');
  await dialog.getByRole('button', { name: 'Stop' }).click();
  await resumeRead(page);
  await expect(backup).toContainText('Download cancelled.');
  expect(files).toHaveLength(0);

  await integrity.getByPlaceholder('0x0', { exact: true }).fill('0xFFFFFF');
  await integrity.getByPlaceholder('0x100000').fill('2');
  await compute.click();
  await expect(integrity.locator('code')).toHaveText(createHash('md5').update(Buffer.from([0x5a, 0xa5])).digest('hex'));
  expect(await page.evaluate(() => window.trial.hashes)).toEqual([[0xffffff, 2]]);
  expect(forbidden).toEqual([]);

  const offset = backup.getByPlaceholder('0x0', { exact: true });
  const length = backup.getByPlaceholder('0x100000');
  async function checkBoundary(expected: Buffer) {
    await offset.fill('0xFFF000');
    await length.fill('8192');
    const pending = page.waitForEvent('download');
    await backup.getByRole('button', { name: 'Download Flash Region' }).click();
    await checkBinary(await pending, 'manual_flash_region_0xFFF000_0x2000.bin', expected);
  }
  const expected = Buffer.alloc(8192, 0x5a).fill(0xa5, 4096);
  await checkBoundary(expected);
  const bytes = Buffer.from([0xc0, 0xdb]);
  const program = await selectBinary(page, bytes, '0xFFFFFF');
  await confirmMutation(page, program, 'Flash Firmware');
  await expect(page.getByTestId('program-status')).toContainText(/Verified.*921,600 bps/);
  bytes.copy(expected, 4095);
  await checkBoundary(expected);
  await confirmMutation(page, backup.getByRole('button', { name: 'Erase Flash Region' }), 'Erase Flash');
  await expect(backup).toContainText(/Verified.*921,600 bps/);
  await checkBoundary(expected.fill(0xff));
  const mutations = await page.evaluate(() => window.trial.mutations);
  expect(mutations.filter(([op]) => op === 0xe5).map(([, at]) => at)).toEqual([0xfff000, 0x1000000, 0xfff000, 0x1000000]);
  expect(mutations.filter(([op]) => op !== 0xe5).map(([, at]) => at)).toEqual([0xfff000, 0x1000000]);
});

test('refuses a low erase when a stale 32 MiB writer cannot read above 16 MiB', async ({ page }) => {
  const { backup } = await openFlashTools(page, 'flash-32-legacy-uart');
  await backup.getByPlaceholder('0x0', { exact: true }).fill('0x1000');
  await backup.getByPlaceholder('0x100000').fill('4096');
  await confirmMutation(page, backup.getByRole('button', { name: 'Erase Flash Region' }), 'Erase Flash');
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  const { reads, mutations } = await page.evaluate(() => window.trial);
  expect(reads.at(-1)).toEqual([0x1ffffff, 1]);
  expect(mutations).toEqual([]);
});

test('Flash programming validates ranges and verifies both a region and a partition erase', async ({ page }) => {
  const { backup } = await openFlashTools(page, 'flash-erase');
  const offset = backup.getByPlaceholder('0x0', { exact: true });
  const length = backup.getByPlaceholder('0x100000');
  await backup.getByTestId('tool-erase-toggle').click();
  const erase = backup.getByRole('button', { name: 'Erase Flash Region' });
  for (const [start, size] of [['0x10001', '4096'], ['0', '4095'], ['0', '4096x'], ['0x20000', '4096']]) {
    await offset.fill(start);
    await length.fill(size);
    if (await erase.isEnabled()) {
      await erase.click();
      await expect(backup.locator('.v-alert')).toBeVisible();
    }
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(await page.evaluate(() => window.trial.opens)).toBe(1);
  await offset.fill('0x1E000');
  await length.fill('8192');
  await confirmMutation(page, erase, 'Erase Flash');
  await expect(backup).toContainText(/Verified.*USB Serial\/JTAG/);
  await selectFlashPartition(page, backup);
  await confirmMutation(page, backup.getByRole('button', { name: 'Erase Selected Partition' }), 'Erase Flash');
  await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(5);
  await expect(backup).toContainText(/Verified.*USB Serial\/JTAG/);
  const { mutations, reads } = await page.evaluate(() => window.trial);
  expect(mutations).toEqual([[0xe5, 0x1e000], [0xe5, 0x1f000], [0xe5, 0xd000]]);
  expect(reads.filter(([at]) => at === 0xc000)).toHaveLength(5);
  await checkChip(page, flashImage().fill(0xff, 0x1e000).fill(0xff, 0xd000, 0xe000));
});

test('Flash programming erases an entire device and restores the downloaded backup with sector zero last', async ({ page }) => {
  const { backup, files } = await openFlashTools(page, 'flash-erase');
  const original = flashImage();
  await checkChip(page, original);
  await confirmMutation(page, backup.getByRole('button', { name: 'Erase Entire Flash' }), 'Erase Flash');
  await expect(backup).toContainText(/Verified.*USB Serial\/JTAG/);
  await expect(backup.locator('.v-select')).toHaveCount(0);
  await checkChip(page, Buffer.alloc(original.length, 0xff));
  const program = await selectBinary(page, readFileSync(await files[0].path()), '0x0');
  await expect(program).toHaveText('Restore Entire Flash');
  await expect(page.getByTestId('flash-offset-input').locator('input')).toBeDisabled();
  await expect(page.getByTestId('flash-erase-first')).toHaveCount(0);
  await confirmMutation(page, program, 'Restore Entire Flash');
  await expect(page.getByTestId('program-status')).toContainText(/Verified.*USB Serial\/JTAG/);
  await selectFlashPartition(page, backup); // Reinspection discovered the restored non-default table.
  const { requests, opens, closes, mutations } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 7, 7]);
  const sectors = original.length / 4096;
  expect(mutations.filter(([op]) => op === 0xe5)).toHaveLength(2 * sectors);
  expect(mutations.slice(0, sectors).every(([op]) => op === 0xe5)).toBe(true);
  expect(mutations.at(-2)).toEqual([0xe5, 0]);
  expect(mutations.at(-1)?.[1]).toBe(0);
  await checkChip(page, original);
});

test('Flash programming with erase first blanks the rest of the chip without erasing any sector twice', async ({ page }) => {
  await openFlashTools(page, 'flash-erase');
  const bytes = Buffer.alloc(90, 0xdb);
  const program = await selectBinary(page, bytes, '0x15C53');
  await page.getByTestId('flash-erase-first').locator('input').check();
  await confirmMutation(page, program, 'Flash Firmware');
  await expect(page.getByTestId('program-status')).toContainText(/Verified.*USB Serial\/JTAG/);
  const expected = Buffer.alloc(flashImage().length, 0xff);
  bytes.copy(expected, 0x15c53);
  const { mutations } = await page.evaluate(() => window.trial);
  const erased = mutations.filter(([op]) => op === 0xe5).map(([, at]) => at);
  expect(erased).toHaveLength(expected.length / 4096);
  expect(new Set(erased).size).toBe(erased.length);
  await checkChip(page, expected);
});

for (const scenario of ['changed-board', 'changed-flash', 'changed-table', 'flash-protected'] as const) {
  for (const target of ['ESP32-S3', 'ESP32'] as const) {
    test('Flash programming sends no destructive command on ' + scenario + ' for ' + target, async ({ page }) => {
      const { backup } = await openFlashTools(page, scenario, target);
      await selectFlashPartition(page, backup, scenario === 'flash-protected' ? 'settings' : 'otadata');
      await confirmMutation(page, backup.getByRole('button', { name: 'Erase Selected Partition' }), 'Erase Flash');
      await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
      const { commands, opens, closes } = await page.evaluate(() => window.trial);
      expect([opens, closes]).toEqual([2, 2]);
      expect(commands.filter(op => [0xe5, 0xe6, 0xe7].includes(op))).toEqual([]);
      const session = commands.slice(commands.lastIndexOf(8));
      if (scenario === 'flash-protected') expect(session).toEqual(target === 'ESP32' ? [8, ...classicSecurity.map(() => 10)] : [8, 0x14]);
      if (scenario === 'changed-board') expect(session).not.toContain(5);
      if (scenario === 'changed-table') expect(session.at(-1)).toBe(0xe3);
    });
  }
}

test('Flash programming discards a replacement board during refresh without repeating the erase', async ({ page }) => {
  const { backup } = await openFlashTools(page, 'flash-swap');
  await selectFlashPartition(page, backup);
  await confirmMutation(page, backup.getByRole('button', { name: 'Erase Selected Partition' }), 'Erase Flash');
  await expect(page.getByText('Flash verified, but the board could not be inspected again. Reconnect to refresh.')).toBeVisible();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  const { opens, closes, mutations, commands } = await page.evaluate(() => window.trial);
  expect([opens, closes]).toEqual([3, 3]);
  expect(mutations).toEqual([[0xe5, 0xd000]]);
  expect(commands.slice(commands.lastIndexOf(8))).toEqual([8, 0x14, 10, 10]);
});

test('Flash programming never repeats an erase if the device disappears before the reply', async ({ page }) => {
  const { backup } = await openFlashTools(page, 'flash-unplug');
  await confirmMutation(page, backup.getByRole('button', { name: 'Erase Entire Flash' }), 'Erase Flash');
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(page.getByText(/Flash operation failed/)).toBeVisible();
  await expect(page.getByTestId('connection-recovery')).toContainText('USB disconnected.');
  const { mutations, opens, closes } = await page.evaluate(() => window.trial);
  expect(mutations).toEqual([[0xe5, 0]]);
  expect([opens, closes]).toEqual([2, 2]);
});

test('Flash programming rejects oversized files and partition overflow before confirmation', async ({ page }) => {
  await openFlashTools(page, 'flash-erase');
  const program = await selectBinary(page, Buffer.alloc(0x20001), '0x0');
  await expect(program).toBeDisabled();
  await expect(page.getByTestId('program-status')).toBeVisible();
  for (const [name, size] of [['flash_0x0_0x10000.bin', 65536], ['flash_0x0_0x20000 (1).bin', 8192]] as const) {
    await page.getByTestId('firmware-input').locator('input[type=file]').setInputFiles({
      name, mimeType: 'application/octet-stream', buffer: Buffer.alloc(size),
    });
    await expect(page.getByTestId('program-status')).toContainText('The full backup size must match');
    await expect(program).toBeDisabled();
  }
  await selectBinary(page, Buffer.alloc(4097), '0x0');
  await page.getByTestId('flash-preset-select').click();
  await page.getByRole('option', { name: /settings/ }).click();
  await program.click();
  await expect(page.getByTestId('program-status')).toContainText('The file exceeds the selected partition.');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await page.evaluate(() => window.trial.opens)).toBe(1);
});

for (const scenario of ['flash-stop', 'flash-corrupt'] as const) {
  test('Flash programming finishes the current sector and never retries on ' + scenario, async ({ page }) => {
    await openFlashTools(page, scenario);
    const bytes = Buffer.alloc(8192, 0xc0);
    const program = await selectBinary(page, bytes, '0x12000');
    await confirmMutation(page, program, 'Flash Firmware');
    if (scenario === 'flash-stop') {
      await page.waitForFunction(() => Boolean(window.trial.resume));
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('USB Serial/JTAG');
      await expect(page.getByTestId('baud-select').locator('.v-field')).toHaveClass(/v-field--disabled/);
      await expect(page.getByTestId('tool-backup-full')).toBeDisabled();
      await dialog.getByRole('button', { name: 'Stop' }).click();
      await resumeRead(page);
    }
    await expect(page.getByText(scenario === 'flash-stop' ? /Flash operation stopped/ : /Flash operation failed/)).toBeVisible();
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    const { commands, opens, closes, mutations } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([2, 2]);
    expect(mutations).toEqual([[0xe5, 0x12000], [0xe7, 0x12000]]);
    expect(commands.slice(-4)).toEqual([0xe5, 0xe7, 0xe3, 0xe3]);
    if (scenario === 'flash-stop') {
      await page.getByTestId('connect-btn').click();
      await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
      await page.getByText('Flash Tools', { exact: true }).click();
      await checkChip(page, flashImage().fill(0xc0, 0x12000, 0x13000));
    }
  });
}

async function openRegisters(page: Page, scenario: Scenario, target: TrialChip = 'ESP32-S3') {
  const { forbidden } = await openFlashTools(page, scenario, target);
  const card = page.getByTestId('tool-register-card');
  const address = card.getByTestId('register-address-input').locator('input');
  const value = card.getByTestId('register-value-input').locator('input');
  const mask = card.getByTestId('register-mask-input').locator('input');
  const read = card.getByTestId('register-read-btn');
  const write = card.getByTestId('register-write-btn');
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Test Write', exact: true });
  await expect(card).toContainText('ROM download mode');
  await expect(write).toHaveText('Test Write');
  return { card, address, value, mask, read, write, dialog, confirm, forbidden };
}

for (const [transport, name, target, result] of [
  ['usb', 'GPIO_FUNC0_OUT_SEL_CFG_REG', '0x60004554', /Read 0x60004554 = 0x0*500/i],
  ['uart', 'UART0_INT_RAW_REG', '0x60000004', /Read 0x60000004 = 0x80001234/i],
] as const) {
  test('Register Access reads a listed register directly through ROM over ' + transport, async ({ page }) => {
    const { card, address, value, mask, read, write, forbidden } = await openRegisters(page, transport);
    if (transport === 'uart') await selectBaud(page, 460800);
    const quickSelect = card.locator('.register-quick-select input');
    await quickSelect.click();
    // Vuetify virtualizes the list, so only the visible options are rendered.
    await expect(page.getByRole('option', { name: /GPIO_OUT_REG/ })).toHaveAttribute('aria-setsize', '108');
    await quickSelect.fill(name);
    await page.getByRole('option', { name: new RegExp(name) }).click();
    await expect(address).toHaveValue(target);
    await expect(card).toContainText('Read only');
    for (const field of [value, mask, write]) await expect(field).toBeDisabled();
    await read.click();
    await expect(card).toContainText(result);
    await expect(card).toContainText(transport === 'uart' ? '460,800 bps' : 'USB Serial/JTAG');
    const { commands, requests, opens, closes, registers, baudRates } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 2, 2]);
    expect(baudRates).toEqual(transport === 'uart' ? [921600, 460800] : [115200, 115200]);
    expect(registers).toEqual([[Number(target)]]);
    // Only ROM sync, security, MAC and the selected word. No RAM upload.
    expect(commands.slice(commands.lastIndexOf(8))).toEqual([8, 0x14, 10, 10, 10]);
    expect(forbidden).toEqual([]);
  });
}

test('Register Access rejects malformed inputs, unlisted addresses and forbidden masks without opening a port', async ({ page }) => {
  const { address, value, mask, read, write } = await openRegisters(page, 'usb');
  for (const invalid of ['0x600046FCjunk', '0x1600046FC', '0x60007044', '0x60000000', '0x60004555']) {
    await address.fill(invalid);
    await expect(read).toBeDisabled();
    await expect(write).toBeDisabled();
  }
  await address.fill('0x600046FC');
  await expect(read).toBeEnabled();
  await expect(mask).toHaveValue('');
  await value.fill('0x01');
  for (const invalid of ['0', '-1', '0x01x', '0x10000000', '0x100000001']) {
    await mask.fill(invalid);
    await expect(write).toBeDisabled();
  }
  await mask.fill('0x01');
  await expect(write).toBeEnabled();
  for (const invalid of ['', '0x12junk', '-1', '4294967296']) {
    await value.fill(invalid);
    await expect(write).toBeDisabled();
  }
  await address.fill('0x60004004');
  await value.fill('0x02');
  for (const reserved of ['0x01', '0x08', '0x80000', '0x100000']) {
    await mask.fill(reserved);
    await expect(write).toBeDisabled();
  }
  expect(await page.evaluate(() => window.trial.opens)).toBe(1);
});

test('Register Access confirms a temporary masked write and verifies restoration over UART', async ({ page }) => {
  const { card, address, value, mask, write, dialog, confirm, forbidden } = await openRegisters(page, 'uart');
  await address.fill('0x600046FC');
  await value.fill('0xC0');
  await mask.fill('0xFF');
  await write.click();
  await expect(dialog).toContainText(/GPIO_DATE_REG.*0x600046FC.*value 0x0*C0.*mask 0x0*FF/i);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => window.trial.opens)).toBe(1);
  await write.click();
  await confirm.click();
  await expect(card).toContainText(/Before 0xA1234567.*Test 0xA12345C0.*Restored 0xA1234567/i);
  await expect(card).toContainText('921,600 bps');
  await address.fill('0x60004004');
  await expect(card).not.toContainText('Restored');
  await expect(value).toHaveValue('');
  await expect(mask).toHaveValue('');
  await expect(write).toBeDisabled();
  const { commands, requests, opens, closes, registers, baudRates } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 2, 2]);
  expect(baudRates).toEqual([921600, 921600]);
  const date = 0x600046fc;
  expect(registers).toEqual([[date], [date], [date, 0xc0, 0xff, 0], [date], [date, 0x67, 0xff, 0], [date]]);
  expect(commands.slice(commands.lastIndexOf(8))).toEqual([8, 0x14, 10, 10, 10, 10, 9, 10, 9, 10]);
  expect(forbidden).toEqual([]);
});

test('Register Access dismisses a pending test on unplug without opening the port', async ({ page }) => {
  const { address, value, mask, write, dialog } = await openRegisters(page, 'usb');
  await address.fill('0x600046FC');
  await value.fill('0');
  await mask.fill('1');
  await write.click();
  await expect(dialog).toBeVisible();
  await page.evaluate(() => window.trial.unplug());
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  expect(await page.evaluate(() => window.trial.opens)).toBe(1);
});

for (const scenario of ['usb', 'register-enabled'] as const) {
  test('Register Access checks GPIO1 before testing its output latch on ' + scenario, async ({ page }) => {
    const { card, address, value, mask, write, confirm } = await openRegisters(page, scenario);
    await address.fill('0x60004004');
    await value.fill('2');
    await mask.fill('2');
    await write.click();
    await confirm.click();
    const enabled = scenario === 'register-enabled';
    await expect(card).toContainText(enabled
      ? 'The GPIO test requires disabled, unrouted outputs. No write was made.'
      : /Before 0x0*80.*Test 0x0*82.*Restored 0x0*80/i);
    await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
    const out = 0x60004004;
    const { registers, opens, closes } = await page.evaluate(() => window.trial);
    expect(registers).toEqual(enabled ? [[0x60004020]] : [
      [0x60004020], [0x60004558], [out], [out], [out, 2, 2, 0], [out], [out, 0, 2, 0], [out],
    ]);
    expect([opens, closes]).toEqual([2, 2]);
  });
}

for (const scenario of ['changed-board', 'register-restore'] as const) {
  test('Register Access disconnects and reports ' + scenario, async ({ page }) => {
    const { address, value, mask, write, confirm } = await openRegisters(page, scenario);
    await address.fill('0x600046FC');
    await value.fill('0');
    await mask.fill('1');
    await write.click();
    await confirm.click();
    await expect(page.getByText(scenario === 'changed-board'
      ? 'Register diagnostics failed. Reconnect and try again.'
      : 'Register restoration could not be verified. Reset the board before reconnecting.')).toBeVisible();
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    const { registers, opens, closes } = await page.evaluate(() => window.trial);
    const date = 0x600046fc;
    expect(registers).toEqual(scenario === 'changed-board' ? [] : [
      [date], [date], [date, 0, 1, 0], [date], [date, 1, 1, 0], [date],
    ]);
    expect([opens, closes]).toEqual([2, 2]);
  });
}

// The initial session reads the table, the two signature prefixes and any FAT mapping metadata.
async function checkDiscovery(page: Page, offsets: number[], extra: [number, number][] = []) {
  const { requests, opens, closes, commands, reads } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 1, 1]);
  expect(commands.filter(op => op === 6)).toHaveLength(1); // One RAM upload.
  expect(commands).not.toContain(0xeb); // Full partition checks are always on demand.
  const expected: [number, number][] = [[0xc000, 3072], ...extra];
  for (const base of offsets) expected.push([base, 1024], [base + 4096, 1024]);
  expect(ranges(reads)).toEqual(ranges(expected));
}

function detectedFilesystemCell(page: Page, label: string) {
  return page.locator('.partition-table-row').filter({
    has: page.locator('.partition-table-label').getByText(label, { exact: true }),
  }).getByRole('cell').nth(3);
}

async function checkDetectedFilesystems(page: Page, formats: Record<string, string>) {
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
  await page.getByText('Partitions', { exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Detected filesystem' })).toBeVisible();
  for (const [label, format] of Object.entries(formats)) {
    await expect(detectedFilesystemCell(page, label)).toHaveText(format);
  }
}

// A successful load must cover the entire selected volume once, including free space.
// The merged ranges also catch skipped, duplicated or out-of-partition reads.
async function checkFilesystemReads(page: Page, blocks: number, base = 0x320000) {
  const reads = await page.evaluate(() => window.trial.reads);
  const lastTable = reads.map(([offset]) => offset).lastIndexOf(0xc000);
  expect(ranges(reads.slice(lastTable + 1))).toEqual([[base, blocks * 4096]]);
}

async function previewHello(page: Page, table: Locator) {
  await table.getByRole('button', { name: 'View hello.txt' }).click();
  const preview = page.getByRole('dialog').filter({ hasText: 'hello.txt' });
  await expect(preview.locator('.spiffs-viewer__content')).toHaveText('Hello, ESPStub!');
  await preview.getByRole('button', { name: 'Close' }).click();
}

async function checkDetails(panel: Locator, fs: 'LittleFS' | 'FATFS', values: string[], used: string, free: string) {
  const details = panel.locator('.littlefs-details');
  const fields = fs === 'LittleFS' ? ['Block size', 'Block count', 'Filename limit']
    : ['Wear levelling', 'Sector size', 'Cluster size', 'Cluster count'];
  await expect(details.locator('dt')).toHaveText(['Partition name', 'Detected format', ...fields]);
  await expect(details.locator('dd')).toHaveText(values);
  const usage = panel.locator('.filesystem-usage');
  await expect(usage).toContainText(used);
  await expect(usage).toContainText(free);
  await expect(usage.locator('.v-progress-linear')).toBeVisible();
}

function fsButton(root: Locator, name: string) {
  return root.getByRole('button', { name, exact: true });
}

async function volumeAction(panel: Locator, action: 'format' | 'restore') {
  await panel.getByTestId('partition-actions').click();
  return panel.page().getByTestId('volume-' + action);
}

async function checkFormat(panel: Locator, enabled: boolean) {
  const format = await volumeAction(panel, 'format');
  await expect(format).toBeVisible();
  await expect(format).toBeEnabled({ enabled });
  await panel.page().keyboard.press('Escape');
  await expect(format).toBeHidden();
}

async function fileAction(table: Locator, file: string, action: string) {
  const row = table.getByRole('row').filter({ has: table.page().getByText(file, { exact: true }) });
  await row.getByTestId('file-actions').click();
  return table.page().getByTestId('fs-' + action);
}

async function checkEditControls(panel: Locator, fs: BrowserFs) {
  await expect(panel).not.toContainText(fs + ' is in read-only mode.');
  await expect(fsButton(panel, 'Backup')).toBeEnabled();
  await expect(await fileAction(panel, 'hello.txt', 'rename')).toBeEnabled();
  await expect(panel.page().getByTestId('fs-delete')).toBeEnabled();
  await panel.page().keyboard.press('Escape');
  await checkFormat(panel, false);
  await expect(await volumeAction(panel, 'restore')).toBeEnabled();
  await panel.page().keyboard.press('Escape');
  await expect(fsButton(panel, 'Save to Flash')).toHaveCount(0);
  await expect(panel.locator('.upload-picker input[type=file]')).toBeEnabled();
  if (fs === 'SPIFFS') {
    await expect(fsButton(panel, 'New Folder')).toHaveCount(0);
    await expect(await fileAction(panel, 'docs', 'rename')).toHaveCount(0);
    await expect(panel.page().getByTestId('fs-delete')).toHaveCount(0);
    await panel.page().keyboard.press('Escape');
  } else {
    await expect(fsButton(panel, 'New Folder')).toBeEnabled();
  }
}

async function volumeBytes(page: Page) {
  return Buffer.from(await page.evaluate(() => window.trial.volumeImage()), 'base64');
}

for (const [fs, scenario] of [['LittleFS', 'lfs-usb'], ['FATFS', 'fat-usb'], ['SPIFFS', 'spi-usb']] as const) {
  test('edits JSON, compares uploads and exports a local ' + fs + ' draft', async ({ page }) => {
    await connect(page, scenario);
    const { table, panel } = await openFilesystem(page, fs);
    await expect(table).toContainText('hello.txt');
    const original = await volumeBytes(page);
    const picker = panel.locator('.upload-picker input[type=file]');
    const dialog = page.getByRole('dialog');
    const file = { name: 'cfg.json', mimeType: 'application/json', buffer: Buffer.from('{"id":1}') };
    await picker.setInputFiles(file);
    await (await fileAction(table, 'cfg.json', 'edit')).click();
    const input = dialog.getByRole('textbox');
    await input.fill('{');
    await expect(fsButton(dialog, 'Stage changes')).toBeDisabled();
    await input.fill('{"id":2}');
    await fsButton(dialog, 'Format JSON').click();
    await fsButton(dialog, 'Stage changes').click();
    await expect(dialog).toHaveCount(0);
    const formatted = Buffer.from('{\n  "id": 2\n}');
    expect(await downloadBytes(page, table, 'cfg.json')).toEqual(formatted);
    await picker.setInputFiles(file);
    await expect(dialog.locator('pre').first()).toHaveText(formatted.toString());
    await expect(dialog.locator('pre').last()).toHaveText(file.buffer.toString());
    await fsButton(dialog, 'Cancel').click();
    await expect(dialog).toHaveCount(0);
    const image = page.waitForEvent('download');
    await fsButton(panel, 'Export modified .bin').click();
    const bytes = readFileSync(await (await image).path());
    expect(bytes.length).toBe(original.length);
    expect(bytes.equals(original)).toBe(false);
    await expect(fsButton(panel, 'Save to Flash')).toHaveCount(0);
    for (const name of ['hello.txt', 'cfg.json']) {
      await table.getByRole('row').filter({ hasText: name }).getByRole('checkbox').check();
    }
    const archive = page.waitForEvent('download');
    await fsButton(panel, 'Download ZIP').click();
    const zip = readFileSync(await (await archive).path());
    expect(zip.includes(formatted)).toBe(true);
    expect(zip.includes(Buffer.from('hello.txt'))).toBe(true);
    await confirmMutation(page, fsButton(panel, 'Delete selected'), 'Confirm');
    await expect(table).not.toContainText('hello.txt');
    await expect(table).not.toContainText('cfg.json');
    expect((await volumeBytes(page)).equals(original)).toBe(true);
    expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);
  });

  test('reviews and undoes individual ' + fs + ' changes without touching the device', async ({ page }) => {
    await connect(page, scenario);
    const { panel, table } = await openFilesystem(page, fs);
    await expect(table).toContainText('hello.txt');
    await expect(panel).toContainText('Last read at');
    const details = fsButton(panel, 'Technical details');
    const field = panel.locator('.littlefs-details dt').first();
    await expect(field).toBeHidden();
    await details.click();
    await expect(field).toBeVisible();
    await details.click();
    const original = await downloadBytes(page, table, 'hello.txt');
    await panel.locator('.upload-picker input[type=file]').setInputFiles({
      name: 'review.txt', mimeType: 'text/plain', buffer: Buffer.from('New'),
    });
    // The first edit also loads the filesystem writer and its WebAssembly binary.
    await expect(table).toContainText('review.txt', { timeout: 15000 });
    await confirmMutation(page, (await fileAction(table, 'hello.txt', 'delete')), 'Confirm');
    await expect(filesystemMenu(page, fs).getByTestId('partition-count')).toHaveText('2');
    await expect(filesystemMenu(page, fs).locator('.v-chip:not([data-testid="partition-count"])')).toHaveText('2');
    await page.getByText('Device Info', { exact: true }).click();
    await expect(page.getByTestId('startup-check')).toContainText('Save or undo');
    await expect(page.getByRole('button', { name: 'Check startup' })).toBeDisabled();
    await filesystemMenu(page, fs).click();
    await fsButton(panel, 'Review changes (2)').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Removed');
    await expect(dialog).toContainText('Added');
    await fsButton(dialog, 'Undo /hello.txt').click();
    await expect(dialog).toContainText('Review changes (1)');
    await expect(table).toContainText('hello.txt');
    await expect(table).toContainText('review.txt');
    await fsButton(dialog, 'Undo /review.txt').click();
    await expect(dialog).toHaveCount(0);
    await expect(panel).not.toContainText('Unsaved changes');
    await expect(table).not.toContainText('review.txt');
    await expect(fsButton(panel, 'Save to Flash')).toHaveCount(0);
    expect(await downloadBytes(page, table, 'hello.txt')).toEqual(original);
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);
    expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
  });
}

test('compact explorer keeps filters visible, supports keyboard history and offers exports in read-only mode', async ({ page }) => {
  await connect(page, 'lfs-usb');
  const { panel, table } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  await page.getByTestId('read-only-toggle').click();
  const root = fsButton(panel, 'Root');
  await root.press('/');
  const search = panel.getByRole('textbox', { name: 'Filter files' });
  await expect(search).toBeFocused();
  await search.fill('hello');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(search).toBeVisible();
  await expect(table).not.toContainText('empty.txt');
  await search.press('Escape');
  await expect(table).toContainText('empty.txt');
  await fsButton(panel, 'Add').click();
  await page.getByText('New file', { exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'File name' }).fill('configuration-for-a-long-name.txt');
  await dialog.getByRole('textbox', { name: 'File contents' }).fill('offline');
  await fsButton(dialog, 'Create').click();
  await expect(table).toContainText('configuration-for-a-long-name.txt', { timeout: 15000 });
  await expect(fsButton(panel, 'Export .bin')).toBeEnabled();
  await expect(fsButton(panel, 'Save to Flash')).toHaveCount(0);
  await expect(fsButton(panel, 'Back up before saving')).toHaveCount(0);
  await root.press('Control+z');
  await expect(table).not.toContainText('configuration-for-a-long-name.txt');
  await root.press('Control+Shift+z');
  await expect(table).toContainText('configuration-for-a-long-name.txt');
  await page.setViewportSize({ width: 320, height: 700 });
  const more = fsButton(table, 'Actions for configuration-for-a-long-name.txt');
  await expect(more).toBeInViewport({ ratio: 1 });
  await more.click();
  await expect(page.getByTestId('fs-edit')).toBeVisible();
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
});

test('creates, copies, finds and moves a file within the local partition', async ({ page }) => {
  await connect(page, 'lfs-usb');
  const { panel, table } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  const dialog = page.getByRole('dialog');
  await fsButton(panel, 'New file').click();
  await dialog.getByRole('textbox', { name: 'File name' }).fill('demo.json');
  const content = dialog.getByRole('textbox', { name: 'File contents' });
  await content.fill('{');
  await expect(fsButton(dialog, 'Create')).toBeDisabled();
  await content.fill('{"ok":true}');
  await fsButton(dialog, 'Create').click();
  await expect(table).toContainText('demo.json');
  await table.getByText('demo.json', { exact: true }).click({ button: 'right' });
  await page.getByTestId('fs-copy').click();
  const choose = async (folder: string) => {
    await dialog.locator('.v-select').click();
    await page.getByRole('option', { name: folder, exact: true }).click();
  };
  await choose('/assets');
  await fsButton(dialog, 'Copy').click();
  await expect(dialog).toHaveCount(0);
  await fsButton(panel, 'File type').click();
  await page.getByTestId('search-all-folders').click();
  await panel.getByRole('textbox', { name: 'Filter files' }).fill('demo.json');
  await expect(table.getByText('demo.json', { exact: true })).toHaveCount(2);
  const nested = table.getByRole('row').filter({ hasText: '/assets' });
  await nested.getByTestId('file-actions').click();
  await page.getByTestId('fs-move').click();
  await choose('/');
  await expect(fsButton(dialog, 'Move')).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'New name' }).fill('demo2.json');
  await fsButton(dialog, 'Move').click();
  await expect(dialog).toHaveCount(0);
  await panel.getByRole('textbox', { name: 'Filter files' }).fill('demo2');
  expect(await downloadBytes(page, table, '/demo2.json')).toEqual(Buffer.from('{"ok":true}'));
  await panel.getByTestId('partition-actions').click();
  await page.getByTestId('volume-storage').click();
  await expect(dialog).toContainText('/demo2.json');
  await expect(dialog).toContainText('/assets/data.bin');
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
  expect(await page.evaluate(() => window.trial.opens)).toBe(2);
});

test('previews adjacent files and compares a text draft with the original without a flash write', async ({ page }) => {
  await connect(page, 'lfs-usb');
  const { panel, table } = await openFilesystem(page, 'LittleFS');
  await fsButton(table, 'View empty.txt').click();
  const preview = page.getByTestId('filesystem-preview');
  await expect(preview).toContainText('This file is empty.');
  await fsButton(preview, 'Next file').click();
  await expect(preview.locator('pre')).toHaveText('Hello, ESPStub!');
  await fsButton(preview, 'Edit').click();
  const editor = page.getByRole('dialog', { name: 'Edit /hello.txt' });
  const field = editor.getByRole('textbox');
  await field.fill('Hello, ESPConnect!');
  await fsButton(editor, 'Compare with original').click();
  const sides = editor.locator('.comparison pre');
  await expect(sides.first()).toHaveText('Hello, ESPStub!');
  await expect(sides.last()).toHaveText('Hello, ESPConnect!');
  await expect(sides.last().locator('mark')).toContainText('Connect');
  await fsButton(editor, 'Stage changes').click();
  await expect(table.getByText('Edited', { exact: true })).toBeVisible();
  await fsButton(panel, 'Undo last change').click();
  expect(await downloadBytes(page, table, 'hello.txt')).toEqual(Buffer.from('Hello, ESPStub!\n'));
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
});

test('undo and redo preserve local changes until a new partition snapshot', async ({ page }) => {
  await connect(page, 'lfs-usb');
  const { panel, table, read } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  const original = await volumeBytes(page);
  const undo = fsButton(panel, 'Undo last change');
  const redo = fsButton(panel, 'Redo last change');
  await panel.locator('.upload-picker input').setInputFiles([
    { name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from('1') },
    { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('2') },
  ]);
  await expect(table.getByText('Added', { exact: true })).toHaveCount(2);
  await expect(fsButton(panel, 'Save to Flash')).toHaveCount(0);
  await undo.click();
  await expect(table).not.toContainText('one.txt');
  await expect(table).not.toContainText('two.txt');
  await expect(panel).not.toContainText('Unsaved changes');
  await redo.click();
  await expect(fsButton(panel, 'Review changes (2)')).toBeVisible();
  expect(await downloadBytes(page, table, 'one.txt')).toEqual(Buffer.from('1'));
  const pending = page.waitForEvent('download');
  await fsButton(panel, 'Back up before saving').click();
  await checkBinary(await pending, 'LittleFS-320000.bin', original);
  await expect(fsButton(panel, 'Save to Flash')).toBeEnabled();
  await undo.click();
  await read.click();
  await expect(table).toContainText('hello.txt');
  await expect(panel.getByTestId('draft-bar')).toHaveCount(0);
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
});

async function backupVolume(page: Page, panel: Locator, fs: BrowserFs, original: Buffer, offset = 0x320000) {
  const pending = page.waitForEvent('download');
  await fsButton(panel, 'Backup').click();
  await checkBinary(await pending, fs + '-' + offset.toString(16) + '.bin', original);
  await checkFormat(panel, true);
}

for (const [fs, scenario, target] of [
  ['LittleFS', 'lfs-uart', 'ESP32'],
  ['LittleFS', 'lfs-usb', 'ESP32-C6'],
  ['FATFS', 'fat-uart', 'ESP32-H2'], // Includes wear-levelling metadata.
  ['SPIFFS', 'spi-usb', 'ESP32-S3'],
] as const) {
  test('stages ' + fs + ' edits and only programs changed sectors on ' + target, async ({ page }) => {
    test.setTimeout(60_000);
    const forbidden = await connect(page, scenario, undefined, target);
    const { panel, table, read } = await openFilesystem(page, fs, target);
    await expect(table).toContainText('hello.txt');
    const original = await volumeBytes(page);
    const save = fsButton(panel, 'Save to Flash');
    const payload = Buffer.from('Staged text.\n');
    await panel.locator('.upload-picker input[type=file]').setInputFiles({
      name: 'upload.txt', mimeType: 'text/plain', buffer: payload,
    });
    await (await fileAction(table, 'upload.txt', 'rename')).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'New name' }).fill('changed.txt');
    await fsButton(dialog, 'Rename').click();
    await fsButton(table, 'View changed.txt').click();
    await expect(dialog.locator('.spiffs-viewer__content')).toHaveText('Staged text.');
    await fsButton(dialog, 'Close').click();
    await confirmMutation(page, (await fileAction(table, 'hello.txt', 'delete')), 'Confirm');
    await expect(table).not.toContainText('hello.txt');
    if (fs !== 'SPIFFS') {
      await fsButton(panel, 'New Folder').click();
      await dialog.getByRole('textbox', { name: 'Folder name' }).fill('testfolder');
      await fsButton(dialog, 'Create').click();
      await expect(fsButton(table, 'testfolder')).toBeVisible();
    }
    await expect(panel).toContainText('Unsaved changes');
    await expect(save).toHaveCount(0);
    await backupVolume(page, panel, fs, original);
    await save.click();
    await expect(dialog).toContainText('0x320000');
    await fsButton(dialog, 'Cancel').click();
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);
    expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
    expect(forbidden).toEqual([]);

    // Hold the first comparison read inside the writer, before any erase.
    await pauseReadAt(page, 0x320000);
    await confirmMutation(page, save, 'Confirm');
    await page.waitForFunction(() => Boolean(window.trial.resume));
    const check = dialog.filter({ hasText: 'Checking the original partition' });
    await expect(panel.getByText('Board unchanged', { exact: true })).toHaveCount(0);
    await expect(check).toContainText(target === 'ESP32' ? '460,800 bps'
      : scenario.endsWith('uart') ? '921,600 bps' : 'USB Serial/JTAG');
    expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
    await resumeRead(page);
    await expect(panel).not.toContainText('Unsaved changes');
    await expect(read).toBeEnabled();
    await expect(save).toHaveCount(0);
    await checkFormat(panel, true);

    const after = await volumeBytes(page);
    // An optional later backup still contains the most recently verified bytes.
    await backupVolume(page, panel, fs, after);
    const changed: number[] = [];
    for (let i = 0; i < original.length; i += 4096) {
      if (!original.subarray(i, i + 4096).equals(after.subarray(i, i + 4096))) changed.push(0x320000 + i);
    }
    const { mutations, requests, opens, closes, reads } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 3, 3]);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.length).toBeLessThan(original.length / 4096);
    expect(mutations.filter(([op]) => op === 0xe5).map(([, at]) => at)).toEqual(changed);
    expect(mutations.some(([op]) => op === 0xe7)).toBe(true);
    // One table check, the entire unchanged source, then an independent readback per changed sector.
    const start = reads.map(([at]) => at).lastIndexOf(0xc000) + 1;
    const end = reads.findIndex(([at, length], i) => i >= start && at + length === 0x320000 + original.length);
    expect(end).toBeGreaterThan(start);
    expect(ranges(reads.slice(start, end + 1))).toEqual([[0x320000, original.length]]);
    expect(ranges(reads.slice(end + 1))).toEqual(ranges(changed.map(at => [at, 4096])));
    await read.click();
    await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(4);
    expect(await downloadBytes(page, table, 'changed.txt')).toEqual(payload);
    await expect(table).not.toContainText(/upload\.txt|hello\.txt/);
    if (fs !== 'SPIFFS') await expect(fsButton(table, 'testfolder')).toBeVisible();
    await checkFilesystemReads(page, original.length / 4096);
  });

  test('formats ' + fs + ' and restores the exact backup after a fresh read with one download on ' + target, async ({ page }) => {
    test.setTimeout(60_000);
    await connect(page, scenario, undefined, target);
    const { panel, table, read } = await openFilesystem(page, fs, target);
    await expect(table).toContainText('hello.txt');
    const original = await volumeBytes(page);
    const save = fsButton(panel, 'Save to Flash');
    let downloads = 0;
    page.on('download', () => downloads++);
    await backupVolume(page, panel, fs, original);
    await confirmMutation(page, await volumeAction(panel, 'format'), 'Confirm');
    await expect(table).toContainText('No files');
    expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
    await confirmMutation(page, save, 'Confirm');
    await expect(panel).not.toContainText('Unsaved changes');
    await read.click();
    await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(4);
    await expect(table).toContainText('No files');
    const blank = await volumeBytes(page);
    expect(blank.equals(original)).toBe(false);
    const chooser = page.waitForEvent('filechooser');
    await (await volumeAction(panel, 'restore')).click();
    await (await chooser).setFiles({ name: 'backup.bin', mimeType: 'application/octet-stream', buffer: original });
    await fsButton(page.getByRole('dialog'), 'Confirm').click();
    await expect(table).toContainText('hello.txt');
    await checkFormat(panel, true);
    await expect(save).toBeEnabled();
    await confirmMutation(page, save, 'Confirm');
    await expect(panel).not.toContainText('Unsaved changes');
    expect((await volumeBytes(page)).equals(original)).toBe(true);
    expect(downloads).toBe(1);
  });

  test('refuses a stale ' + fs + ' snapshot before the first erase on ' + target, async ({ page }) => {
    await connect(page, scenario, undefined, target);
    const { panel, table } = await openFilesystem(page, fs, target);
    await expect(table).toContainText('hello.txt');
    const original = await volumeBytes(page);
    await backupVolume(page, panel, fs, original);
    await confirmMutation(page, (await fileAction(table, 'hello.txt', 'delete')), 'Confirm');
    await expect(table).not.toContainText('hello.txt');
    // Firmware changed the last byte of the physical image while the host edited its copy.
    await page.evaluate(() => window.trial.changeVolumeTail());
    await confirmMutation(page, fsButton(panel, 'Save to Flash'), 'Confirm');
    await expect(panel).toContainText('The partition changed on the device. Nothing was written.');
    await expect(panel).toContainText('Unsaved changes');
    await checkFilesystemReads(page, original.length / 4096);
    const { opens, closes, mutations } = await page.evaluate(() => window.trial);
    expect([opens, closes]).toEqual([3, 3]);
    expect(mutations).toEqual([]);
    original[original.length - 1] ^= 1;
    expect((await volumeBytes(page)).equals(original)).toBe(true);
  });
}

test('remembers a backup per filesystem partition until disconnect', async ({ page }) => {
  await connect(page, 'lfs-usb');
  const { panel, tabs, table } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  await checkFormat(panel, false);
  await backupVolume(page, panel, 'LittleFS', await volumeBytes(page));

  await page.getByText('Partitions', { exact: true }).click();
  await filesystemMenu(page, 'LittleFS').click();
  await checkFormat(panel, true);
  await selectVolume(tabs, 'scratch');
  await expect(table).toContainText('No files');
  await expect(fsButton(panel, 'Backup')).toBeEnabled();
  await checkFormat(panel, false);
  await selectVolume(tabs, 'spiffs');
  await expect(table).toContainText('hello.txt');
  await checkFormat(panel, true);

  // Reuse the same page, board and port. Only the connection has changed.
  await page.getByTestId('disconnect-btn').click();
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await page.getByTestId('connect-btn').click();
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
  await filesystemMenu(page, 'LittleFS').click();
  await expect(tabs.first()).toHaveText('spiffs');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(table).toContainText('hello.txt');
  await checkEditControls(panel, 'LittleFS');
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
});

// Hold the first response from a newly selected partition until the old view has been cleared.
async function pauseReadAt(page: Page, offset: number) {
  await page.evaluate(address => { window.trial.pauseAt = address; }, offset);
}

async function resumeRead(page: Page) {
  await page.evaluate(() => {
    const resume = window.trial.resume!;
    delete window.trial.resume;
    resume();
  });
}

test('uses the selected UART rate per session and keeps cached files across idle changes', async ({ page }) => {
  const forbidden = await connect(page, 'lfs-baud-uart', 460800);
  const baudField = page.getByTestId('baud-select').locator('.v-field');
  async function resumeWhileLocked() {
    await page.waitForFunction(() => Boolean(window.trial.resume));
    await expect(baudField).toHaveClass(/v-field--disabled/);
    await resumeRead(page);
  }
  await resumeWhileLocked();
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
  await selectBaud(page, 1500000);
  expect(await page.evaluate(() => window.trial.baudRates)).toEqual([460800]);
  const { table } = await openFilesystem(page, 'LittleFS');
  await expect(page.getByRole('dialog').locator('.progress-dialog__label'))
    .toHaveText('Reading LittleFS @ 1,500,000 bps - 4,096 of 65,536 bytes');
  await resumeWhileLocked();
  await expect(table).toContainText('hello.txt');
  await checkFilesystemReads(page, 16);
  await selectBaud(page, 115200);
  await previewHello(page, table);
  expect(await downloadBytes(page, table, 'hello.txt')).toEqual(Buffer.from('Hello, ESPStub!\n'));
  expect(await page.evaluate(() => window.trial.baudRates)).toEqual([460800, 1500000]);

  await openApps(page);
  await expect(page.locator('.apps-tab__card')).toHaveCount(3);
  const { requests, opens, closes, baudRates, commands } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 3, 3]);
  expect(baudRates).toEqual([460800, 1500000, 115200]);
  expect(commands).not.toContain(0x0f); // Web Serial opens directly at the chosen rate.
  expect(forbidden).toEqual([]);
});

async function chooseCreationFormat(page: Page, cell: Locator, format: string, large = false) {
  await fsButton(cell, 'Create filesystem').click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Create filesystem' });
  await expect(fsButton(dialog, 'Download image')).toBeDisabled();
  await dialog.locator('.v-select').click();
  const options = page.getByRole('listbox', { name: 'Filesystem format' });
  await expect(options.getByRole('option', { name: /FAT16/ })).toHaveCount(large ? 1 : 0);
  await options.getByRole('option', { name: format }).click();
  await expect(fsButton(dialog, 'Download image')).toBeEnabled();
  return dialog;
}

async function downloadCreatedImage(page: Page, dialog: Locator, name: string) {
  const pending = page.waitForEvent('download');
  await fsButton(dialog, 'Download image').click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe(name);
  return readFileSync(await file.path());
}

test('checks erased partitions on demand and caches both results on a 32 MiB MXIC ESP32-S3', async ({ page }) => {
  const forbidden = await connect(page, 'erased-mxic-usb');
  await checkDetectedFilesystems(page, {
    fatfs: '—', sealed: '—', spiffs: 'Check if erased', littlefs: 'Check if erased',
  });
  // Neither Connect nor opening the table should wait for an erased check.
  await checkDiscovery(page, [0x1910000, 0x1fd0000], [[0x1fcf000, 36], [0x1fdf000, 36]]);
  const before = await page.evaluate(() => window.trial.reads.length);
  const checks = [[0x1910000, 0x6c0000], [0x1fd0000, 0x10000]];
  for (const [index, label] of ['spiffs', 'littlefs'].entries()) {
    const cell = detectedFilesystemCell(page, label);
    await cell.getByRole('button', { name: 'Check if erased' }).click();
    await page.waitForFunction(() => Boolean(window.trial.resume));
    await expect(cell).toContainText('Checking');
    await expect(cell.getByRole('button', { name: /Checking/ })).toBeDisabled();
    expect(await page.evaluate(() => window.trial.erasedChecks)).toEqual(checks.slice(0, index + 1));
    await resumeRead(page);
    await expect(cell).toContainText(index === 0 ? 'Unformatted' : 'Unknown');
  }
  for (const fs of ['SPIFFS', 'FATFS', 'LittleFS'] as const) {
    await expect(filesystemMenu(page, fs)).toHaveClass(/v-list-item--disabled/);
  }
  await page.getByText('Session Log', { exact: true }).click();
  await page.getByText('Partitions', { exact: true }).click();
  await expect(detectedFilesystemCell(page, 'spiffs')).toContainText('Unformatted');
  await expect(detectedFilesystemCell(page, 'littlefs')).toHaveText('Unknown');
  const { erasedChecks, reads, mutations, requests, opens, closes } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 3, 3]);
  expect(erasedChecks).toEqual(checks);
  // Each action rechecks the table, while the partition bytes stay on the MCU.
  expect(reads.slice(before)).toEqual([[0xc000, 3072], [0xc000, 3072]]);
  expect(mutations).toEqual([]);

  // A supported 32 MiB part still requires a backup before any flash change.
  const dialog = await chooseCreationFormat(page, detectedFilesystemCell(page, 'spiffs'), 'Raw FAT16', true);
  await expect(fsButton(dialog, 'Backup')).toBeEnabled();
  await expect(fsButton(dialog, 'Save to Flash')).toBeDisabled();
  const image = await downloadCreatedImage(page, dialog, 'fat16_0x1910000.bin');
  expect(image.length).toBe(0x6c0000);
  expect(image.toString('ascii', 54, 59)).toBe('FAT16');
  expect(image.readUInt16LE(510)).toBe(0xaa55);
  expect(image.readUInt16LE(11) * image.readUInt16LE(19)).toBe(image.length);
  expect(await page.evaluate(() => window.trial.opens)).toBe(3);
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
  expect(forbidden).toEqual([]);
});

async function prepareNewFilesystem(page: Page, target: TrialChip, choice: string, upper = false) {
  const scenario = upper ? 'create-32-usb' : target === 'ESP32' ? 'create-uart' : 'create-usb';
  const forbidden = await connect(page, scenario, undefined, target);
  await expect(page.getByTestId('device-summary')).toContainText(target);
  await page.getByText('Partitions', { exact: true }).click();
  const cell = detectedFilesystemCell(page, 'blank');
  await fsButton(cell, 'Check if erased').click();
  await expect(cell).toContainText('Unformatted');
  const dialog = await chooseCreationFormat(page, cell, choice);
  const save = fsButton(dialog, 'Save to Flash');
  await expect(save).toBeDisabled();
  return { cell, dialog, save, forbidden };
}

async function backUpErasedPartition(page: Page, dialog: Locator, offset = 0x320000) {
  const download = page.waitForEvent('download');
  await fsButton(dialog, 'Backup').click();
  await checkBinary(await download, 'erased_0x' + offset.toString(16) + '.bin', Buffer.alloc(0x10000, 0xff));
  await expect(fsButton(dialog, 'Save to Flash')).toBeEnabled();
}

for (const [target, choice, kind, fs, detected] of [
  ['ESP32-S3', 'LittleFS v2.1', 'littlefs21', 'LittleFS', 'LittleFS v2.1'],
  ['ESP32-H2', 'LittleFS v2.0', 'littlefs20', 'LittleFS', 'LittleFS v2.0'],
  ['ESP32', 'SPIFFS', 'spiffs', 'SPIFFS', 'SPIFFS'],
  ['ESP32-C6', 'Raw FAT12', 'fat12', 'FATFS', 'FAT12'],
] as const) {
  test('creates ' + choice + ' in an erased partition and opens it immediately on ' + target, async ({ page }) => {
    const { cell, dialog, save, forbidden } = await prepareNewFilesystem(page, target, choice);
    const image = await downloadCreatedImage(page, dialog, kind + '_0x320000.bin');
    expect(image.length).toBe(0x10000);
    const changed: number[] = [];
    for (let at = 0; at < image.length; at += 4096) {
      if (image.subarray(at, at + 4096).some(byte => byte !== 0xff)) changed.push(0x320000 + at);
    }
    expect(changed.length).toBeGreaterThan(0);
    // Exporting the new image does not count as a backup of the original partition.
    await expect(save).toBeDisabled();
    await backUpErasedPartition(page, dialog);
    await save.click();
    const confirmation = page.getByRole('dialog').filter({ hasText: 'Check that your firmware supports this format.' });
    await expect(confirmation).toContainText('blank');
    await expect(confirmation).toContainText('0x320000');
    await expect(confirmation).toContainText('write ' + changed.length + ' sectors');
    expect(forbidden).toEqual([]); // Load the writer only after explicit confirmation.
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);
    expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
    await fsButton(confirmation, 'Confirm').click();
    await expect(cell).toHaveText(detected, { timeout: 15000 });
    expect((await volumeBytes(page)).equals(image)).toBe(true);
    const { mutations, erasedChecks, reads } = await page.evaluate(() => window.trial);
    expect(erasedChecks).toEqual([[0x320000, 0x10000]]);
    expect(mutations.filter(([op]) => op === 0xe5).map(([, at]) => at)).toEqual(changed);
    expect(mutations.filter(([op]) => op !== 0xe5).map(([, at]) => at)).toEqual(changed);
    // The full source was checked, then each modified sector was read back.
    const first = reads.map(([at]) => at).lastIndexOf(0xc000) + 1;
    const last = reads.findIndex(([at, count], i) => i >= first && at + count === 0x330000);
    expect(ranges(reads.slice(first, last + 1))).toEqual([[0x320000, image.length]]);
    expect(ranges(reads.slice(last + 1))).toEqual(ranges(changed.map(at => [at, 4096])));
    await filesystemMenu(page, fs).click();
    await expect(page.locator('.v-window-item--active .filesystem-table')).toContainText('No files');
    // The original backup still counts for the new filesystem in this connection.
    await checkFormat(page.locator('.v-window-item--active .filesystem-manager'), true);
    expect(await page.evaluate(() => window.trial.requests)).toBe(1);
  });
}

test('creates a filesystem ending exactly at 32 MiB on ESP32-S3 with 0x1940C8', async ({ page }) => {
  const { cell, dialog, save, forbidden } = await prepareNewFilesystem(page, 'ESP32-S3', 'LittleFS v2.1', true);
  const image = await downloadCreatedImage(page, dialog, 'littlefs21_0x1ff0000.bin');
  await backUpErasedPartition(page, dialog, 0x1ff0000);
  expect(forbidden).toEqual([]);
  await confirmMutation(page, save, 'Confirm');
  await expect(cell).toHaveText('LittleFS v2.1');
  expect((await volumeBytes(page)).equals(image)).toBe(true);
  const { erasedChecks, mutations, reads } = await page.evaluate(() => window.trial);
  expect(erasedChecks).toEqual([[0x1ff0000, 0x10000]]);
  expect(mutations.length).toBeGreaterThan(0);
  expect(mutations.every(([, at]) => at >= 0x1ff0000 && at < 0x2000000)).toBe(true);
  expect(reads).toContainEqual([0x1ffffff, 1]);
  expect(reads.some(([at, length]) => length > 1 && at + length === 0x2000000)).toBe(true);
});

test('protects a read-only erased partition and a populated SPIFFS volume on a writable chip', async ({ page }) => {
  const forbidden = await connect(page, 'spi-readonly');
  await page.getByText('Partitions', { exact: true }).click();
  const row = detectedFilesystemCell(page, 'fat');
  await fsButton(row, 'Check if erased').click();
  await expect(row).toContainText('Unformatted');
  const dialog = await chooseCreationFormat(page, row, 'LittleFS v2.0');
  await expect(dialog).toContainText('This partition is read-only.');
  await expect(fsButton(dialog, 'Save to Flash')).toHaveCount(0);
  await fsButton(dialog, 'Close').click();
  await expect(dialog).toBeHidden();
  // Connect and the explicit erased check each opened the simulated port once.
  const { panel, table } = await openFilesystem(page, 'SPIFFS', 'ESP32-S3', 2);
  await expect(table).toContainText('hello.txt');
  await expect(panel).toContainText('SPIFFS is in read-only mode.');
  await checkFormat(panel, false);
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('cancels filesystem creation and retains the erased partition backup across format choices', async ({ page }) => {
  const { cell, dialog, save, forbidden } = await prepareNewFilesystem(page, 'ESP32-S3', 'SPIFFS');
  await backUpErasedPartition(page, dialog);
  await confirmMutation(page, save, 'Cancel');
  await expect(save).toBeEnabled();
  await fsButton(dialog, 'Close').click();
  await expect(dialog).toBeHidden();
  const second = await chooseCreationFormat(page, cell, 'LittleFS v2.0');
  await expect(fsButton(second, 'Save to Flash')).toBeEnabled();
  await fsButton(second, 'Close').click();
  await expect(cell).toContainText('Unformatted');
  const { mutations, erasedChecks, opens } = await page.evaluate(() => window.trial);
  expect(opens).toBe(2);
  expect(erasedChecks).toHaveLength(1);
  expect(mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('refuses to create a filesystem if the erased partition changed after verification', async ({ page }) => {
  const { cell, dialog, save } = await prepareNewFilesystem(page, 'ESP32-S3', 'LittleFS v2.1');
  await backUpErasedPartition(page, dialog);
  await page.evaluate(() => window.trial.changeVolumeTail());
  await confirmMutation(page, save, 'Confirm');
  await expect(page.getByText('The partition changed on the device. Nothing was written.')).toBeVisible();
  await expect(fsButton(cell, 'Check if erased')).toBeEnabled();
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
  const original = Buffer.alloc(0x10000, 0xff);
  original[original.length - 1] = 0xfe;
  expect((await volumeBytes(page)).equals(original)).toBe(true);
  await fsButton(cell, 'Check if erased').click();
  await expect(cell).toHaveText('Unknown');
});

test('cancels an erased check, releases the port and allows retry on the same connection', async ({ page }) => {
  const forbidden = await connect(page, 'erased-mxic-usb');
  await checkDetectedFilesystems(page, { spiffs: 'Check if erased' });
  const cell = detectedFilesystemCell(page, 'spiffs');
  const check = cell.getByRole('button', { name: 'Check if erased' });
  await check.click();
  await page.waitForFunction(() => window.trial.erasedChecks.length === 1);
  await cell.getByRole('button', { name: 'Cancel' }).click();
  await expect(check).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(2);
  await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
  await check.click();
  await page.waitForFunction(() => window.trial.erasedChecks.length === 2);
  await resumeRead(page);
  await expect(cell).toContainText('Unformatted');
  const { requests, opens, closes, mutations } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 3, 3]);
  expect(mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('rejects an erased check before scanning if the partition table changed', async ({ page }) => {
  const forbidden = await connect(page, 'spi-table-changed');
  await checkDetectedFilesystems(page, { fat: 'Check if erased' });
  await detectedFilesystemCell(page, 'fat').getByRole('button', { name: 'Check if erased' }).click();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  const { opens, closes, reads, commands } = await page.evaluate(() => window.trial);
  expect([opens, closes]).toEqual([2, 2]);
  expect(reads.at(-1)).toEqual([0xc000, 3072]);
  expect(commands).not.toContain(0xeb);
  expect(forbidden).toEqual([]);
});

test('a Flash Tools refresh offers erased checks again without running them', async ({ page }) => {
  await connect(page, 'spi-usb');
  await checkDetectedFilesystems(page, { littlefs: 'SPIFFS', fat: 'Check if erased' });
  const fat = detectedFilesystemCell(page, 'fat');
  await fat.getByRole('button', { name: 'Check if erased' }).click();
  await expect(fat).toContainText('Unformatted');
  await page.getByText('Flash Tools', { exact: true }).click();
  const backup = page.getByTestId('tool-backup-card');
  await backup.getByPlaceholder('0x0', { exact: true }).fill('0x320000');
  await backup.getByPlaceholder('0x100000').fill('16384');
  await confirmMutation(page, backup.getByRole('button', { name: 'Erase Flash Region' }), 'Erase Flash');
  await expect(backup).toContainText(/Verified.*USB Serial\/JTAG/);
  await page.getByText('Partitions', { exact: true }).click();
  await expect(detectedFilesystemCell(page, 'littlefs')).toHaveText('Check if erased');
  await expect(fat).toHaveText('Check if erased');
  expect(await page.evaluate(() => window.trial.erasedChecks)).toEqual([[0x330000, 0x10000]]);
});

// Independent size labels from the production loader. Recognition must preserve the raw
// flash ID and must never grant high-address reads or enable a new writer by itself.
for (const [jedec, capacity, target] of [
  [0x3280c2, '256 KB', 'ESP32-S3'], [0x3380c2, '512 KB', 'ESP32-S3'],
  [0x3480c2, '1 MB', 'ESP32-S3'], [0x3580c2, '2 MB', 'ESP32-S3'],
  [0x3680c2, '4 MB', 'ESP32-H2'], [0x3780c2, '8 MB', 'ESP32'],
  [0x3880c2, '16 MB', 'ESP32-C6'], [0x3980c8, '32 MB', 'ESP32-S3'],
  [0x3a80c2, '64 MB', 'ESP32-S3'], [0x2040ef, '64 MB', 'ESP32-S3'],
  [0x2140ef, '128 MB', 'ESP32-S3'], [0x2240ef, '256 MB', 'ESP32-S3'],
] as const) {
  const raw = '0x' + jedec.toString(16).toUpperCase();
  test('recognizes alternate flash capacity ' + raw + ' on ' + target + ' as ' + capacity, async ({ page }) => {
    const upper = jedec === 0x3980c8; // Same capacity and memory type as the MXIC exception, different vendor.
    const scenario = upper ? 'lfs-32-usb' : target === 'ESP32-C6' || target === 'ESP32' ? 'uart' : 'usb';
    const forbidden = await connect(page, scenario, undefined, target, { jedec });
    const summary = page.getByTestId('device-summary');
    await expect(summary).toContainText(target);
    await expect(summary).toContainText(raw);
    await expect(summary.locator('.summary-value').first()).toHaveText(capacity.replace(' ', ''));
    await expect(summary.locator('.detail-card__item').filter({ hasText: 'Flash Device' })).toContainText(capacity);
    await page.getByText('Partitions', { exact: true }).click();
    await expect(page.getByRole('row', { name: /trial_factory/ })).toContainText('0x10000');
    if (upper) await checkDiscovery(page, []);
    await page.getByText('Flash Tools', { exact: true }).click();
    const backup = page.getByTestId('tool-backup-card');
    await backup.getByTestId('tool-erase-toggle').click();
    await expect(backup.getByRole('button', { name: 'Erase Entire Flash' })).toBeDisabled();
    await expect(page.getByTestId('firmware-input').locator('input[type=file]')).toBeDisabled();
    if (upper) {
      await selectFlashPartition(page, backup, 'spiffs');
      await backup.getByRole('button', { name: 'Download Selected Partition' }).click();
      await expect(backup).toContainText('within the first 16 MiB');
      expect(await page.evaluate(() => window.trial.opens)).toBe(1);
    }
    expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
    expect(forbidden).toEqual([]);
  });
}

test('reads 32 MiB LittleFS on ESP32-S3 with 0x1940EF but refuses every programming path', async ({ page }) => {
  const forbidden = await connect(page, 'lfs-32-usb', undefined, 'ESP32-S3', { jedec: 0x1940ef });
  const summary = page.getByTestId('device-summary');
  await expect(summary).toContainText('ESP32-S3');
  await expect(summary).toContainText('USB Serial/JTAG');
  await expect(summary).toContainText('0x1940EF');
  await expect(summary.locator('.summary-value').first()).toHaveText('32MB');
  await expect(summary.locator('.detail-card__item').filter({ hasText: 'Flash Device' })).toContainText('32 MB');
  await checkDetectedFilesystems(page, { spiffs: 'LittleFS v2.0' });
  await expect(page.getByRole('row', { name: /spiffs/i })).toContainText('0x1910000');
  await checkDiscovery(page, [0x1910000, 0x1920000]);

  const { panel, table } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  await expect(panel).toContainText('LittleFS is in read-only mode.');
  await checkFormat(panel, false);
  await expect(await volumeAction(panel, 'restore')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(fsButton(panel, 'Save to Flash')).toHaveCount(0);
  await previewHello(page, table);
  await checkFilesystemReads(page, 16, 0x1910000);

  await page.getByText('Flash Tools', { exact: true }).click();
  const backup = page.getByTestId('tool-backup-card');
  await selectFlashPartition(page, backup, 'spiffs');
  await expect(backup.getByPlaceholder('0x0', { exact: true })).toHaveValue('0x1910000');
  await backup.getByTestId('tool-erase-toggle').click();
  for (const name of ['Erase Selected Partition', 'Erase Flash Region', 'Erase Entire Flash']) {
    await expect(backup.getByRole('button', { name, exact: true })).toBeDisabled();
  }
  await expect(page.getByTestId('firmware-input').locator('input[type=file]')).toBeDisabled();
  const original = await volumeBytes(page);
  const file = page.waitForEvent('download');
  await backup.getByRole('button', { name: 'Download Selected Partition' }).click();
  await checkBinary(await file, 'spiffs_0x1910000.bin', original);
  await checkFilesystemReads(page, 16, 0x1910000);
  const { requests, opens, closes, mutations } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 3, 3]);
  expect(mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

test('backs up and edits 32 MiB MXIC LittleFS at 0x1910000 on ESP32-S3', async ({ page }) => {
  const forbidden = await connect(page, 'lfs-32-usb');
  await expect(page.getByTestId('device-summary')).toContainText('0x3980C2');
  await checkDetectedFilesystems(page, { spiffs: 'LittleFS v2.0' });
  await checkDiscovery(page, [0x1910000, 0x1920000]);
  const { panel, table, read } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  await checkEditControls(panel, 'LittleFS');
  const original = await volumeBytes(page);
  await backupVolume(page, panel, 'LittleFS', original, 0x1910000);
  await confirmMutation(page, (await fileAction(table, 'hello.txt', 'delete')), 'Confirm');
  const save = fsButton(panel, 'Save to Flash');
  await expect(save).toBeEnabled();
  expect(forbidden).toEqual([]);
  await confirmMutation(page, save, 'Confirm');
  await expect(panel).not.toContainText('Unsaved changes');
  const { mutations, reads } = await page.evaluate(() => window.trial);
  expect(mutations.length).toBeGreaterThan(0);
  expect(mutations.every(([, at]) => at >= 0x1910000 && at < 0x1920000)).toBe(true);
  const start = reads.map(([at]) => at).lastIndexOf(0xc000) + 1;
  expect(reads[start]).toEqual([0x1ffffff, 1]);
  const end = reads.findIndex(([at, length], i) => i > start && at + length === 0x1920000);
  expect(ranges(reads.slice(start + 1, end + 1))).toEqual([[0x1910000, original.length]]);
  await read.click();
  await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(4);
  await expect(table).not.toContainText('hello.txt');
  await checkFilesystemReads(page, 16, 0x1910000);
});

for (const [target, jedec] of [
  ['ESP32-S3', 0x194068], ['ESP32', 0x3980c2], ['ESP32-C6', 0x1940c8], ['ESP32-H2', 0x1970ef], ['ESP32-C3', 0x1940c8],
] as const) {
  test('keeps 24-bit read bounds for 32 MiB flash 0x' + jedec.toString(16) + ' on ' + target, async ({ page }) => {
    const forbidden = await connect(page, 'lfs-32-usb', undefined, target, { jedec });
    await expect(page.getByTestId('device-summary')).toContainText('32MB');
    await checkDiscovery(page, []); // No signature reads outside the 24-bit window.
    await expect(filesystemMenu(page, 'LittleFS')).toHaveClass(/v-list-item--disabled/);
    await page.getByText('Flash Tools', { exact: true }).click();
    const backup = page.getByTestId('tool-backup-card');
    await backup.getByTestId('tool-erase-toggle').click();
    await expect(backup.getByRole('button', { name: 'Erase Entire Flash' })).toBeDisabled();
    await expect(page.getByTestId('firmware-input').locator('input[type=file]')).toBeDisabled();
    await backup.getByTestId('tool-backup-full').click();
    await expect(backup).toContainText('within the first 16 MiB');
    await selectFlashPartition(page, backup, 'spiffs');
    await backup.getByRole('button', { name: 'Download Selected Partition' }).click();
    await expect(backup).toContainText('within the first 16 MiB');
    expect(await page.evaluate(() => window.trial.opens)).toBe(1);
    expect(forbidden).toEqual([]);
  });
}

test('reports LittleFS v2.1 geometry and clears it during a refresh', async ({ page }) => {
  await connect(page, 'lfs-v21');
  await checkDetectedFilesystems(page, { spiffs: 'LittleFS v2.1', scratch: 'LittleFS v2.0' });
  await expect(filesystemMenu(page, 'FATFS')).toHaveClass(/v-list-item--disabled/);
  await checkDiscovery(page, [0x320000, 0x343000]);
  const { panel, read, table } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('info.txt');
  // Two metadata pairs hold both inline files. The volume has 35 blocks.
  await checkDetails(panel, 'LittleFS', ['spiffs', 'LittleFS v2.1', '4,096 B', '35', '255 B'],
    'Used 11.4% (16 KB / 140 KB)', 'Free 124 KB');
  await checkFilesystemReads(page, 35);

  await read.click();
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(panel.locator('.littlefs-details, .filesystem-usage')).toHaveCount(0);
  await page.evaluate(() => window.trial.resume!());
  await expect(panel.locator('.littlefs-details')).toContainText('LittleFS v2.1');
  await checkFilesystemReads(page, 35);
  expect(await page.evaluate(() => window.trial.opens)).toBe(3);
});

for (const transport of ['usb', 'uart'] as const) {
  test('reads LittleFS once for local previews and exact downloads over ' + transport, async ({ page }) => {
    const forbidden = await connect(page, `lfs-${transport}`);
    const { panel, table } = await openFilesystem(page, 'LittleFS');
    await expect(table).toContainText('hello.txt');
    // Six directory and four file blocks are allocated. All 16 must be transferred.
    await checkDetails(panel, 'LittleFS', ['spiffs', 'LittleFS v2.0', '4,096 B', '16', '64 B'],
      'Used 62.5% (40 KB / 64 KB)', 'Free 24 KB');
    await expect(table.getByRole('row', { name: /empty.txt/ })).toContainText('0 B');
    await expect(table).not.toContainText('readme.txt');
    await checkEditControls(panel, 'LittleFS');
    await checkFilesystemReads(page, 16);

    await table.getByText('assets', { exact: true }).click();
    await table.getByText('docs', { exact: true }).click();
    await page.getByText('Partitions', { exact: true }).click();
    await filesystemMenu(page, 'LittleFS').click();
    const view = table.getByRole('button', { name: 'View readme.txt' });
    await expect(view).toBeEnabled();
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);

    await view.click();
    const preview = page.getByRole('dialog').filter({ hasText: 'readme.txt' });
    await expect(preview.locator('.spiffs-viewer__content')).toHaveText('Nested file');
    const textDownload = page.waitForEvent('download');
    await preview.getByRole('button', { name: 'Download' }).click();
    const text = await textDownload;
    expect(text.suggestedFilename()).toBe('readme.txt');
    expect(readFileSync(await text.path(), 'utf8')).toBe('Nested file\n');
    await preview.getByRole('button', { name: 'Close' }).click();
    await panel.locator('.filesystem-breadcrumbs').getByText('assets', { exact: true }).click();
    await expect(table.getByRole('button', { name: 'View data.bin' })).toBeDisabled();
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);

    const expected = Buffer.from(Uint8Array.from({ length: 12345 }, (_, i) => (37 * i + 11) % 256));
    expect(await downloadBytes(page, table, 'data.bin')).toEqual(expected);
    await panel.locator('.filesystem-breadcrumbs').getByText('/', { exact: true }).click();
    await previewHello(page, table);
    await checkFilesystemReads(page, 16);

    await page.getByText('Session Log', { exact: true }).click();
    await expect(page.locator('.log-output')).not.toContainText(/readme\.txt|data\.bin|Nested file/);
    const { requests, opens, closes, commands, reads } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 2, 2]);
    expect(commands.filter(op => op === 0xe9)).toHaveLength(1);
    expect(commands.filter(op => op === 6)).toHaveLength(2);
    expect(reads.filter(([offset]) => offset === 0xc000)).toHaveLength(2);
    expect(forbidden).toEqual([]);
  });
}

test('clears LittleFS details on selection and distinguishes an empty volume from damaged, erased or SPIFFS data', async ({ page }) => {
  await connect(page, 'lfs-format');
  const { panel, table, read, tabs } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  for (const error of ['LittleFS integrity checks failed', 'No supported LittleFS volume', 'Detected SPIFFS on this partition']) {
    await read.click();
    await expect(panel).toContainText(error);
    await expect(panel).not.toContainText('hello.txt');
    await expect(panel.locator('.littlefs-details, .filesystem-usage')).toHaveCount(0);
    await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
    await checkFilesystemReads(page, 2);
  }
  await read.click();
  await expect(table).toContainText('hello.txt');
  await pauseReadAt(page, 0x330000);
  await expect(tabs).toHaveText(['spiffs', 'scratch']);
  await selectVolume(tabs, 'scratch');
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(panel).not.toContainText('hello.txt');
  await expect(panel.locator('.littlefs-details, .filesystem-usage')).toHaveCount(0);
  await resumeRead(page);
  await expect(panel).toContainText('No files');
  // Even an empty filesystem reserves two blocks for the root directory.
  await checkDetails(panel, 'LittleFS', ['scratch', 'LittleFS v2.0', '4,096 B', '4', '64 B'],
    'Used 50% (8 KB / 16 KB)', 'Free 8 KB');
  await expect(panel).not.toContainText(/integrity checks failed|No supported LittleFS|Detected SPIFFS/);
  const { requests, opens, closes } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 7, 7]);
  await checkFilesystemReads(page, 4, 0x330000);
});

async function selectVolume(tabs: Locator, label: string) {
  const tab = tabs.filter({ hasText: label });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

for (const transport of ['usb', 'uart'] as const) {
  test('reads FAT12 and FAT16 once each for local previews and exact downloads over ' + transport, async ({ page }) => {
    const forbidden = await connect(page, `fat-${transport}`);
    const { panel, tabs, table } = await openFilesystem(page, 'FATFS');
    // Alternate the two formats so both raw and ESP-IDF wear-levelled volumes are covered.
    const wl12 = transport === 'uart';
    await expect(table).toContainText('hello.txt');
    await checkDetails(panel, 'FATFS', ['fat12', 'FAT12', wl12 ? 'ESP-IDF v2' : 'None', '4,096 B', '4,096 B', '12'],
      'Used 66.7% (32 KB / 48 KB)', 'Free 16 KB');
    await fsButton(panel, 'Technical details').click();
    await expect(panel).toContainText('Data capacity 49,152 B');
    await fsButton(panel, 'Technical details').click();
    await expect(table.getByRole('row', { name: /empty.txt/ })).toContainText('0 B');
    await checkEditControls(panel, 'FATFS');
    await checkFilesystemReads(page, wl12 ? 20 : 16);

    await table.getByRole('button', { name: 'assets', exact: true }).press('Enter');
    await table.getByRole('button', { name: 'docs', exact: true }).press('Space');
    const name = 'flight-recorder-Ω.txt';
    const view = table.getByRole('button', { name: 'View ' + name });
    await expect(view).toBeEnabled();
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);
    await view.click();
    const preview = page.getByRole('dialog').filter({ hasText: name });
    await expect(preview.locator('.spiffs-viewer__content')).toHaveText('Nested file');
    const textDownload = page.waitForEvent('download');
    await preview.getByRole('button', { name: 'Download' }).click();
    const text = await textDownload;
    expect(text.suggestedFilename()).toBe(name);
    expect(readFileSync(await text.path(), 'utf8')).toBe('Nested file\n');
    await preview.getByRole('button', { name: 'Close' }).click();
    await panel.locator('.filesystem-breadcrumbs').getByText('assets', { exact: true }).click();
    const expected = Buffer.from(Uint8Array.from({ length: 12345 }, (_, i) => (37 * i + 11 + Math.floor(i / 4096)) % 256));
    expect(await downloadBytes(page, table, 'data.bin')).toEqual(expected);
    await panel.locator('.filesystem-breadcrumbs').getByText('/', { exact: true }).click();
    await previewHello(page, table);
    expect(await downloadBytes(page, table, 'empty.txt')).toHaveLength(0);
    await checkFilesystemReads(page, wl12 ? 20 : 16);

    await pauseReadAt(page, 0x340000);
    await selectVolume(tabs, 'fat16');
    await page.waitForFunction(() => Boolean(window.trial.resume));
    await expect(panel).not.toContainText('hello.txt');
    await expect(panel.locator('.littlefs-details, .filesystem-usage')).toHaveCount(0);
    await resumeRead(page);
    await expect(table).toContainText('TEST.BIN');
    await checkDetails(panel, 'FATFS', ['fat16', 'FAT16', wl12 ? 'None' : 'ESP-IDF v2', '512 B', '512 B', '5,098'],
      'Used 0.1% (1.5 KB / 2.5 MB)', 'Free 2.5 MB');
    await fsButton(panel, 'Technical details').click();
    await expect(panel).toContainText('Data capacity 2,610,176 B');
    await fsButton(panel, 'Technical details').click();
    await checkFilesystemReads(page, wl12 ? 640 : 648, 0x340000);
    expect(await downloadBytes(page, table, 'TEST.BIN')).toEqual(Buffer.concat([
      Buffer.alloc(512, 0x41), Buffer.alloc(512, 0x42), Buffer.alloc(131, 0x43),
    ]));
    await page.getByText('Session Log', { exact: true }).click();
    await expect(page.locator('.log-output')).not.toContainText(/flight-recorder|data\.bin|TEST\.BIN|Nested file/);
    const { requests, opens, closes, commands, reads } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 3, 3]);
    expect(commands.filter(op => op === 6)).toHaveLength(3);
    expect(reads.filter(([offset]) => offset === 0xc000)).toHaveLength(3);
    expect(forbidden).toEqual([]);
  });
}

test('distinguishes an empty FATFS volume from damaged, erased or LittleFS data', async ({ page }) => {
  await connect(page, 'fat-format');
  const { panel, read, table, tabs } = await openFilesystem(page, 'FATFS');
  await expect(table).toContainText('hello.txt');
  for (const error of ['FATFS integrity checks failed', 'No supported FATFS volume', 'Detected LittleFS on this partition']) {
    await read.click();
    await expect(panel).toContainText(error);
    await expect(panel).not.toContainText('hello.txt');
    await expect(panel.locator('.littlefs-details, .filesystem-usage')).toHaveCount(0);
    await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
  }
  await checkFilesystemReads(page, 2);
  await selectVolume(tabs, 'scratch');
  await expect(table).toContainText('No files');
  await checkDetails(panel, 'FATFS', ['scratch', 'FAT12', 'None', '4,096 B', '4,096 B', '1'],
    'Used 0% (0 B / 4 KB)', 'Free 4 KB');
  await expect(panel).not.toContainText(/integrity checks failed|No supported FATFS|Detected LittleFS/);
  await checkFilesystemReads(page, 4, 0x640000);
  expect(await page.evaluate(() => window.trial.opens)).toBe(6);
});

test('identifies all four formats on Connect and lists only matching volumes in each tool', async ({ page }) => {
  await connect(page, 'fat-uart');
  await checkDetectedFilesystems(page, {
    trial_a: '—', fatfs: '—', sealed: '—',
    fat12: 'FAT12', fat16: 'FAT16', little20: 'LittleFS v2.0', little21: 'LittleFS v2.1',
  });
  // FAT12 has two wear levelling journals and a configuration. Raw FAT16 has only a configuration probe.
  await checkDiscovery(page, [0x320000, 0x340000, 0x600000, 0x610000], [[0x331000, 8192 + 36], [0x5bf000, 36]]);
  const { table, panel, tabs } = await openFilesystem(page, 'FATFS');
  await expect(table).toContainText('hello.txt');
  await expect(panel).toContainText('FATFS Partitions (2)');
  await expect(tabs).toHaveText(['fat12', 'fat16']);
  await tabs.last().hover();
  await expect(page.getByRole('tooltip', { name: 'FAT16 · 2.5 MB · 0x340000', exact: true })).toBeVisible();
  await selectVolume(tabs, 'fat12');
  await table.getByRole('button', { name: 'assets', exact: true }).click();
  expect(await page.evaluate(() => window.trial.opens)).toBe(2);
  await checkFilesystemReads(page, 20);
  await filesystemMenu(page, 'LittleFS').click();
  await expect(panel.locator('.littlefs-details')).toContainText('LittleFS v2.0');
  await expect(tabs).toHaveText(['little20', 'little21']);
  await selectVolume(tabs, 'little20');
  expect(await page.evaluate(() => window.trial.opens)).toBe(3);
  await checkFilesystemReads(page, 16, 0x600000);
  await tabs.first().press('ArrowRight');
  await expect(tabs.last()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await expect(panel.locator('.littlefs-details')).toContainText('LittleFS v2.1');
  await expect(table).toContainText('info.txt');
  await checkFilesystemReads(page, 35, 0x610000);
  await filesystemMenu(page, 'FATFS').click();
  await expect(panel.locator('.littlefs-details')).toContainText('FAT12');
  await expect(panel.locator('.filesystem-breadcrumbs')).toContainText('assets');
  await expect(table).toContainText('data.bin');
  await expect(table).not.toContainText('info.txt');
  expect(await page.evaluate(() => window.trial.opens)).toBe(4);
});

for (const fs of ['LittleFS', 'FATFS'] as const) {
  test('keeps the ' + fs + ' snapshot until a refresh reflects a deleted file', async ({ page }) => {
    await connect(page, fs === 'LittleFS' ? 'lfs-missing' : 'fat-missing');
    const { read, table, panel } = await openFilesystem(page, fs);
    const expected = Buffer.from('Hello, ESPStub!\n');
    expect(await downloadBytes(page, table, 'hello.txt')).toEqual(expected);
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);
    await read.click();
    await expect(table).toContainText(fs === 'LittleFS' ? 'No files' : 'empty.txt');
    await expect(panel).not.toContainText('hello.txt');
    await expect(panel.locator('.littlefs-details')).toBeVisible();
    await checkFilesystemReads(page, 16);
    await read.click();
    expect(await downloadBytes(page, table, 'hello.txt')).toEqual(expected);
    const { requests, opens, closes } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 4, 4]);
  });
}

for (const [fs, scenario] of [['LittleFS', 'lfs-pause'], ['FATFS', 'fat-pause'], ['SPIFFS', 'spi-pause']] as const) {
  test('shows ' + fs + ' read progress, cancels and retries without competing with Apps', async ({ page }) => {
    await connect(page, scenario);
    const { tabs, table, read } = await openFilesystem(page, fs);
    await page.waitForFunction(() => Boolean(window.trial.resume));
    const dialog = page.getByRole('dialog');
    const label = dialog.locator('.progress-dialog__label');
    const bar = dialog.getByRole('progressbar');
    const target = { LittleFS: 'LittleFS', FATFS: 'fat12', SPIFFS: 'littlefs' }[fs];
    const reading = `Reading ${target} via USB Serial/JTAG`;
    await expect(dialog.locator('.v-card-title')).toContainText(fs === 'LittleFS' ? 'Loading LittleFS' : `Reading ${fs}...`);
    await expect(label).toHaveText(`${reading}...`);
    await expect(bar).not.toHaveAttribute('aria-valuenow');
    await resumeRead(page);
    await page.waitForFunction(() => Boolean(window.trial.resume));
    const total = fs === 'SPIFFS' ? '16,384' : '65,536';
    await expect(label).toHaveText(`${reading} - 4,096 of ${total} bytes`);
    await expect(bar).toHaveAttribute('aria-valuenow', fs === 'SPIFFS' ? '25' : '6');
    await expect(read).toBeDisabled();
    await expect(tabs.last()).toBeDisabled();
    await expect(page.locator('.app-drawer__list-item').filter({ hasText: 'Apps' }))
      .toHaveClass(/v-list-item--disabled/);
    const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
    await cancel.click();
    await expect(label).toHaveText(`Stopping ${fs} load...`);
    await expect(cancel).toBeDisabled();
    await resumeRead(page);
    await expect(read).toBeEnabled();
    await expect(page.locator('.filesystem-load-cancelled')).toContainText(fs + ' load cancelled');
    expect(await page.evaluate(() => window.trial.opens)).toBe(2);
    expect(await page.evaluate(() => window.trial.reads.at(-1))).toEqual([0x321000, 3072]);
    await read.click();
    await expect(table).toContainText('hello.txt');
    const { requests, opens, closes } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 3, 3]);
  });
}

test('pages and filters a split LittleFS directory without more device sessions', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', msg => { if (msg.text().includes('[intlify]')) warnings.push(msg.text()); });
  await connect(page, 'lfs-split');
  const { panel, table } = await openFilesystem(page, 'LittleFS');
  await expect(panel).toContainText('96 files');
  await checkFilesystemReads(page, 64);
  await table.locator('.v-pagination__next button').click();
  await expect(table).toContainText('item-025.txt');
  await panel.getByRole('textbox', { name: 'Filter files' }).fill('095');
  await expect(table).toContainText('item-095.txt');
  await expect(table).not.toContainText('item-025.txt');
  expect(await downloadBytes(page, table, 'item-095.txt')).toEqual(Buffer.from('item 095\n'));
  expect(await page.evaluate(() => window.trial.opens)).toBe(2);
  expect(warnings).toEqual([]);
});

test('cancelling a partial LittleFS refresh discards the old snapshot and all partial data', async ({ page }) => {
  await connect(page, 'lfs-cancel-refresh');
  const { read, panel, table } = await openFilesystem(page, 'LittleFS');
  expect(await downloadBytes(page, table, 'empty.txt')).toHaveLength(0);
  await previewHello(page, table);
  await read.click();
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(table).not.toContainText('hello.txt');
  await expect(panel.locator('.littlefs-details, .filesystem-usage')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.evaluate(() => window.trial.resume!());
  await expect(read).toBeEnabled();
  await expect(panel.locator('.filesystem-load-cancelled')).toContainText('LittleFS load cancelled');
  await expect(table).toHaveCount(0);
  await expect(panel.locator('.littlefs-details, .filesystem-usage')).toHaveCount(0);
  expect(await page.evaluate(() => window.trial.reads.at(-1)?.[0])).toBe(0x328000);
  await read.click();
  await previewHello(page, table);
  await checkFilesystemReads(page, 16);
  expect(await page.evaluate(() => window.trial.opens)).toBe(4);
});

async function checkSpiffsDetails(panel: Locator, name: string, pages: number) {
  const details = panel.locator('.littlefs-details');
  await expect(details.locator('dt').last()).toHaveText('Pages in use');
  await expect(details.locator('dd')).toHaveText([name, 'SPIFFS', '4,096 B', '4', '256 B', pages + ' / 60']);
  await expect(panel.locator('.filesystem-usage')).toHaveCount(0);
}

async function downloadBytes(page: Page, table: Locator, name: string) {
  const pending = page.waitForEvent('download');
  await table.getByRole('button', { name: 'Download ' + name, exact: true }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe(name.split('/').at(-1));
  return readFileSync(await file.path());
}

test('Session report excludes identifying strings and needs no new board read', async ({ page }) => {
  await connect(page, 'spi-usb');
  await expect(page.getByTestId('device-summary')).toContainText(/aa:bb:cc:dd:ee:ff/i);
  await page.getByText('Session Log', { exact: true }).click();
  await page.getByTestId('session-report').click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save JSON' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('ESPConnect-report.json');
  const data = readFileSync(await file.path(), 'utf8');
  expect(data).not.toMatch(/aa:bb|trial_factory|hello.txt|ESPConnect-Debug|projectName|macAddress/i);
  expect(JSON.parse(data).board.chip).toBe('ESP32-S3');
  expect(JSON.parse(data).board.partitions.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.trial.opens)).toBe(1);
});

test('routes by detected format and offset and explains unknown data without writing', async ({ page }) => {
  await connect(page, 'spi-usb');
  await expect(page.getByTestId('connection-link')).toContainText('USB Serial/JTAG');
  await page.getByText('Partitions', { exact: true }).click();
  await page.locator('.partition-segment[aria-label^="scratch "]').click();
  const target = page.locator('.partition-selected');
  await expect(target).toContainText('scratch');
  await page.getByRole('button', { name: 'Why?' }).click();
  const prompt = page.getByRole('dialog');
  await expect(prompt).toContainText('Data may be present');
  await expect(prompt.getByRole('button', { name: 'Create filesystem' })).toHaveCount(0);
  await prompt.getByRole('button', { name: 'Cancel' }).click();
  await target.getByRole('button', { name: 'Open files' }).click();
  await expect(page.locator('.littlefs-details')).toContainText('scratch');
  await page.getByText('Partitions', { exact: true }).click();
  await page.locator('#partition-3276800').getByRole('button', { name: 'Open files' }).click();
  await expect(page.locator('.littlefs-details')).toContainText('littlefs');
  await expect(page.locator('.littlefs-details')).toContainText('SPIFFS');
});

test('keeps the partition table usable in a narrow window', async ({ page }) => {
  await connect(page, 'spi-usb');
  await expect(page.getByTestId('device-summary')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Sections' }).click();
  await page.getByText('Partitions', { exact: true }).click();
  const table = page.locator('.partition-view .v-table__wrapper');
  await expect(table).toBeVisible();
  await expect.poll(() => table.evaluate(el => el.clientWidth)).toBeGreaterThan(300);
  await expect.poll(() => table.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
});

test('keeps every SPIFFS partition reachable and the selected tab visible on a phone', async ({ page }) => {
  await connect(page, 'spi-many');
  const { panel, tabs, table } = await openFilesystem(page, 'SPIFFS');
  await expect(table).toContainText('hello.txt');
  await expect(filesystemMenu(page, 'SPIFFS').getByTestId('partition-count')).toHaveText('8');
  await expect(panel).toContainText('SPIFFS Partitions (8)');
  await page.setViewportSize({ width: 320, height: 700 });
  const more = panel.getByTestId('partition-more');
  await expect(more).toBeInViewport({ ratio: 1 });
  await more.click();
  const options = page.getByTestId('partition-option');
  const last = options.filter({ hasText: 'application-6' });
  await expect(last).toContainText(/0x3b0000/i);
  await expect(last).toContainText('16 KB');
  await expect(last).toContainText('SPIFFS');
  const hidden = await options.count();
  expect(hidden + await tabs.count()).toBe(8);
  await expect(more).toContainText('+' + hidden);
  await last.click();
  await expect(table).toContainText('No files');
  const selected = tabs.filter({ hasText: 'application-6' });
  await expect(selected).toHaveAttribute('aria-selected', 'true');
  await expect(selected).toBeInViewport({ ratio: 1 });
  await expect(more).toBeInViewport({ ratio: 1 });
  await checkFilesystemReads(page, 4, 0x3b0000);
  expect(await page.evaluate(() => window.trial.opens)).toBe(3);
});

test('reviews a draft from the partition table and switches tabs only after explicit discard', async ({ page }) => {
  await connect(page, 'lfs-usb');
  const { panel, tabs, table } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  await panel.locator('.upload-picker input').setInputFiles({
    name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('local'),
  });
  await expect(tabs.first().getByTestId('partition-dirty')).toBeVisible();
  await page.getByText('Partitions', { exact: true }).click();
  await page.locator('#partition-' + 0x330000).getByRole('button', { name: 'Open files' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('spiffs');
  await expect(dialog).toContainText('scratch');
  await dialog.getByRole('button', { name: /Review changes/ }).click();
  const review = dialog.filter({ hasText: 'draft.txt' });
  await fsButton(review, 'Close').click();
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(table).toContainText('draft.txt');
  expect(await page.evaluate(() => window.trial.opens)).toBe(2);
  const scratch = tabs.filter({ hasText: 'scratch' });
  await confirmMutation(page, scratch, 'Discard and switch');
  await expect(scratch).toHaveAttribute('aria-selected', 'true');
  await expect(table).toContainText('No files');
  await expect(panel.getByTestId('partition-dirty')).toHaveCount(0);
  await expect(panel.getByTestId('draft-bar')).toHaveCount(0);
  expect(await page.evaluate(() => window.trial.opens)).toBe(3);
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
});

test('reads a SPIFFS volume once for inferred folders, previews and exact downloads', async ({ page }) => {
  const forbidden = await connect(page, 'spi-usb');
  await checkDetectedFilesystems(page, {
    fatfs: '—', sealed: '—', littlefs: 'SPIFFS', fat: 'Check if erased', spiffs: 'Unknown', scratch: 'SPIFFS',
  });
  for (const fs of ['FATFS', 'LittleFS'] as const) {
    await expect(filesystemMenu(page, fs)).toHaveClass(/v-list-item--disabled/);
  }
  await expect(page.getByRole('button', { name: 'Check if erased' })).toHaveCount(1);
  await checkDiscovery(page, [0x320000, 0x330000, 0x340000, 0x350000], [[0x33f000, 36], [0x34f000, 36]]);
  const { table, panel, tabs } = await openFilesystem(page, 'SPIFFS');
  await checkSpiffsDetails(panel, 'littlefs', 7);
  await expect(tabs).toHaveText(['littlefs', 'scratch']);
  await selectVolume(tabs, 'littlefs');
  await checkFilesystemReads(page, 4);
  await checkEditControls(panel, 'SPIFFS');
  await table.getByRole('button', { name: 'View hello.txt' }).click();
  const preview = page.getByRole('dialog').filter({ hasText: 'hello.txt' });
  await expect(preview.locator('.spiffs-viewer__content')).toHaveText('First snapshot');
  await preview.getByRole('button', { name: 'Close' }).click();
  await table.getByRole('button', { name: 'docs', exact: true }).press('Enter');
  expect(await downloadBytes(page, table, 'empty.txt')).toHaveLength(0);
  await table.getByRole('button', { name: 'sub', exact: true }).click();
  await page.getByText('Session Log', { exact: true }).click();
  await expect(page.locator('.log-output')).not.toContainText(/hello\.txt|empty\.txt|data\.bin|First snapshot/);
  await filesystemMenu(page, 'SPIFFS').click();
  const expected = Buffer.from(Uint8Array.from({ length: 533 }, (_, i) => (37 * i + 11) % 256));
  expect(await downloadBytes(page, table, 'data.bin')).toEqual(expected);
  const { opens, closes, requests } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([1, 2, 2]);
  await checkFilesystemReads(page, 4);
  expect(forbidden).toEqual([]);

  await pauseReadAt(page, 0x350000);
  await selectVolume(tabs, 'scratch');
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await expect(panel.locator('.littlefs-details')).toHaveCount(0);
  await expect(table).not.toContainText('data.bin');
  await resumeRead(page);
  await expect(table).toContainText('No files');
  await checkSpiffsDetails(panel, 'scratch', 0);
  await checkFilesystemReads(page, 4, 0x350000);
  await page.getByText('Partitions', { exact: true }).click();
  await filesystemMenu(page, 'SPIFFS').click();
  await checkSpiffsDetails(panel, 'scratch', 0);
  expect(await page.evaluate(() => window.trial.opens)).toBe(3);
});

for (const target of ['ESP32', 'ESP32-S3', 'ESP32-H2', 'ESP32-C3', 'ESP32-C6'] as const) {
  test('keeps SPIFFS and FATFS caches separate for identical paths over UART on ' + target, async ({ page }) => {
    const forbidden = await connect(page, 'spi-uart', undefined, target);
    const { table, panel } = await openFilesystem(page, 'SPIFFS', target);
    expect(await page.evaluate(() => window.trial.erasedChecks)).toEqual([]);
    expect(await downloadBytes(page, table, 'hello.txt')).toEqual(Buffer.from('First snapshot\n'));
    await filesystemMenu(page, 'FATFS').click();
    await expect(panel.locator('.littlefs-details')).toContainText('FAT12');
    await expect(panel.getByTestId('partition-name')).toHaveText('fat12');
    await expect(panel.getByTestId('partition-tab')).toHaveCount(0);
    await expect(panel.getByTestId('partition-more')).toHaveCount(0);
    expect(await downloadBytes(page, table, 'hello.txt')).toEqual(Buffer.from('Hello, ESPStub!\n'));
    await checkFilesystemReads(page, 16, 0x360000);
    await filesystemMenu(page, 'SPIFFS').click();
    await checkSpiffsDetails(panel, 'littlefs', 7);
    expect(await downloadBytes(page, table, 'hello.txt')).toEqual(Buffer.from('First snapshot\n'));
    expect(await page.evaluate(() => window.trial.opens)).toBe(3);
    await page.getByText('Partitions', { exact: true }).click();
    const fat = detectedFilesystemCell(page, 'fat');
    await fat.getByRole('button', { name: 'Check if erased' }).click();
    await expect(fat).toContainText('Unformatted');
    expect(await page.evaluate(() => window.trial.erasedChecks)).toEqual([[0x330000, 0x10000]]);
    expect(forbidden).toEqual([]);
  });
}

test('invalidates a SPIFFS snapshot after damage, erasure or a changed format and recovers fresh bytes', async ({ page }) => {
  await connect(page, 'spi-format');
  const { read, table, panel } = await openFilesystem(page, 'SPIFFS');
  expect(await downloadBytes(page, table, 'hello.txt')).toEqual(Buffer.from('First snapshot\n'));
  for (const error of ['SPIFFS integrity checks failed', 'No supported SPIFFS volume', 'Detected FATFS on this partition']) {
    await read.click();
    await expect(panel).toContainText(error);
    await expect(panel).not.toContainText('hello.txt');
    await expect(panel.locator('.littlefs-details')).toHaveCount(0);
    await expect(page.getByTestId('connection-status')).toContainText('ESP32-S3');
  }
  await checkFilesystemReads(page, 2);
  await read.click();
  expect(await downloadBytes(page, table, 'hello.txt')).toEqual(Buffer.from('Fresh snapshot\n'));
  expect(await page.evaluate(() => window.trial.opens)).toBe(6);
});

test('keeps filesystem tools disabled when only encrypted or mislabeled non-filesystem data is present', async ({ page }) => {
  await connect(page, 'lfs-protected');
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-S3');
  await expect(filesystemMenu(page, 'SPIFFS')).toHaveClass(/v-list-item--disabled/);
  await expect(filesystemMenu(page, 'LittleFS')).toHaveClass(/v-list-item--disabled/);
  await expect(filesystemMenu(page, 'FATFS')).toHaveClass(/v-list-item--disabled/);
  expect(await page.evaluate(() => window.trial.reads)).toEqual([[0xc000, 3072]]);
});

for (const scenario of ['lfs-changed', 'lfs-unplug', 'fat-changed', 'fat-unplug', 'spi-changed', 'spi-unplug'] as const) {
  const fs = scenario.startsWith('lfs-') ? 'LittleFS' : scenario.startsWith('fat-') ? 'FATFS' : 'SPIFFS';
  test('discards the ' + fs + ' listing and preview on ' + scenario, async ({ page }) => {
    const forbidden = await connect(page, scenario);
    const { read, table } = await openFilesystem(page, fs);
    // Only another explicit refresh can see a device or table change.
    await expect(table).toContainText('hello.txt');
    await read.click();
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.locator('.filesystem-manager')).toHaveCount(0);
    await expect(page.locator('.spiffs-viewer__content')).toHaveCount(0);
    const { requests, opens, closes, reads } = await page.evaluate(() => window.trial);
    expect([requests, opens, closes]).toEqual([1, 3, 3]);
    expect(reads.at(-1)).toEqual(scenario.endsWith('-unplug') ? [0x320000, 3072] : [0xc000, 3072]);
    expect(forbidden).toEqual([]);
  });
}

test('does not infer an OTA slot from a bad checksum and an erased record', async ({ page }) => {
  await connect(page, 'no-selection');
  await openApps(page);
  await expect(page.locator('.apps-tab')).toContainText('No valid OTA selection found');
  await expect(page.locator('.apps-tab__card')).toHaveCount(3);
  await expect(page.locator('.apps-tab__chips').getByText('OTA selected')).toHaveCount(0);
});

test('skips encrypted apps and keeps header fields aligned without a standard descriptor', async ({ page }) => {
  await connect(page, 'skipped-prefix');
  await openApps(page);
  const cards = page.locator('.apps-tab__card');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText('Encrypted/Invalid');
  await expect(cards.nth(1)).toContainText('No readable application descriptor');
  await expect(cards.nth(1)).toContainText('0x40381234');
  await expect(cards.nth(1)).not.toContainText('Beacon');
  await expect(cards.nth(2)).toContainText('Weather station');
  await expect(cards.nth(2)).toContainText('OTA selected');
  expect(await page.evaluate(() => window.trial.reads)).not.toContainEqual([0x10000, 176]);
});

test('disconnect drains a pending Apps read and a fresh connection can inspect again', async ({ page }) => {
  await connect(page, 'pause-apps');
  await openApps(page);
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await page.getByTestId('disconnect-btn').click();
  await page.evaluate(() => window.trial.resume!());
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect(page.locator('.apps-tab__card')).toHaveCount(0);
  expect(await page.evaluate(() => window.trial.reads.at(-1))).toEqual([0x10000, 176]);
  await page.getByTestId('connect-btn').click();
  await openApps(page);
  await expect(page.locator('.apps-tab__card')).toHaveCount(3);
  const { requests, opens, closes } = await page.evaluate(() => window.trial);
  expect([requests, opens, closes]).toEqual([2, 4, 4]);
});

for (const scenario of ['changed-board', 'changed-flash', 'changed-table', 'apps-unplug'] as const) {
  test('discards the Apps result on ' + scenario, async ({ page }) => {
    const forbidden = await connect(page, scenario);
    await openApps(page);
    await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(2);
    await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
    await expect(page.getByTestId('device-summary')).toHaveCount(0);
    await expect(page.locator('.apps-tab__card')).toHaveCount(0);
    const { requests, opens, commands, reads } = await page.evaluate(() => window.trial);
    expect([requests, opens]).toEqual([1, 2]);
    if (scenario === 'changed-board') {
      expect(commands.slice(-4)).toEqual([8, 0x14, 10, 10]); // Stop before another upload.
      expect(reads).toEqual([[0xc000, 3072]]);
    }
    if (scenario === 'changed-flash') {
      expect(commands.at(-1)).toBe(0xe2);
      expect(reads).toEqual([[0xc000, 3072]]);
    }
    if (scenario === 'changed-table') expect(reads).toEqual([[0xc000, 3072], [0xc000, 3072]]);
    if (scenario === 'apps-unplug') expect(reads.at(-1)).toEqual([0xe000, 32]);
    expect(forbidden).toEqual([]);
  });
}

test('welcome always tries automatic reset, including a bookmark with the old manual flag', async ({ page }) => {
  await page.addInitScript(installSerial, { scenario: 'uart', target: 'ESP32' });
  await page.goto('/?manualReset=1');
  await expect(page.getByRole('heading', { name: 'Connect your board' })).toBeVisible();
  await expect(page.getByTestId('welcome-connect')).toHaveAccessibleDescription('Connecting may restart the board. It won’t erase your firmware or data.');
  await expect(page.getByTestId('guided-reset')).toHaveCount(0);
  await expect(page.getByText(/BOOT.*RESET/)).toHaveCount(0);
  await page.getByTestId('welcome-connect').click();
  await expect(page.getByTestId('device-summary')).toContainText('ESP32-D0WDQ6-V3');
  await expect(resetPrompt(page)).toBeHidden();
  checkCh340Discovery(await page.evaluate(() => window.trial));
});

test('toolbar read-only mode protects a benchmark and blocks device writes across disconnect', async ({ page }) => {
  const forbidden = await connect(page, 'flash-erase');
  await expect(page.getByTestId('device-summary')).toBeVisible();
  await expect(page.getByTestId('guided-reset')).toHaveCount(0);
  const lock = page.getByRole('button', { name: 'Read-only mode', exact: true });
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await expect(lock.getByText('Off', { exact: true })).toBeVisible();
  await expect(lock).toHaveAttribute('title', 'Turn on read-only mode');
  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await expect(lock.getByText('On', { exact: true })).toBeVisible();
  await expect(lock).toHaveAttribute('title', 'Turn off read-only mode');
  await expect(page.getByTestId('protected-mode')).toBeVisible();
  await page.getByTestId('more-tools').click();
  await page.getByTestId('benchmark-open').click();
  await page.getByTestId('benchmark-run').click();
  await expect(page.getByTestId('benchmark-result')).toContainText('KiB/s', { timeout: 15000 });
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.getByText('Flash Tools', { exact: true }).click();
  await expect(page.getByTestId('firmware-input').locator('input[type=file]')).toBeDisabled();
  await expect(page.getByTestId('flash-program')).toBeDisabled();
  await expect(page.getByTestId('register-write-btn')).toBeDisabled();
  const snapshot = await page.evaluate(() => window.trial);
  expect(snapshot.reads.some(([at]) => at === 0)).toBe(true);
  expect(snapshot.mutations).toEqual([]);
  expect(forbidden).toEqual([]);
  await page.getByTestId('disconnect-btn').click();
  await expect(page.getByTestId('guided-reset')).toHaveCount(0);
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(lock.getByText('On', { exact: true })).toBeInViewport({ ratio: 1 });
  await lock.click();
  await expect(page.getByTestId('protected-mode')).toHaveCount(0);
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await expect(lock.getByText('Off', { exact: true })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => localStorage.getItem('espconnect.board-profiles.v1'))).toBeNull();
});

test('Startup check reads C3 boot and application headers only on request', async ({ page }) => {
  const forbidden = await connect(page, 'usb', undefined, 'ESP32-C3');
  const card = page.getByTestId('startup-check');
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => window.trial.reads)).toEqual([[0xc000, 3072]]);
  await card.getByRole('button', { name: 'Check startup' }).click();
  await expect(card).toContainText('header at 0x0 matches this chip');
  await expect(card).toContainText('2 recognized · 1 erased');
  await expect(card).toContainText('ota_1');
  const snapshot = await page.evaluate(() => window.trial);
  expect(snapshot.reads[1]).toEqual([0, 24]);
  expect(snapshot.mutations).toEqual([]);
  await page.getByText('Apps', { exact: true }).click();
  await expect(page.locator('.apps-tab__card')).toHaveCount(3);
  expect(await page.evaluate(() => window.trial.opens)).toBe(snapshot.opens);
  expect(forbidden).toEqual([]);
});

test('Startup check can distinguish a blank header without a partition table', async ({ page }) => {
  const forbidden = await connect(page, 'blank');
  const card = page.getByTestId('startup-check');
  await card.getByRole('button', { name: 'Check startup' }).click();
  await expect(page.getByTestId('recovery-guide')).toBeVisible();
  await expect(card).toContainText('header at 0x0 is erased');
  await expect(card).toContainText('No ESP-IDF partition table');
  const snapshot = await page.evaluate(() => window.trial);
  expect(snapshot.reads).toEqual([[0, 24]]);
  expect(snapshot.mutations).toEqual([]);
  expect(forbidden).toEqual([]);
});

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
    await page.getByText('Apps', { exact: true }).click();
    await expect(page.locator('.apps-tab')).toContainText('Application partitions cannot be shown');
    expect(await page.evaluate(() => window.trial.opens)).toBe(1);
  });
}

test('discards a late response after unplugging during discovery', async ({ page }) => {
  await connect(page, 'unplug');
  await expect.poll(() => page.evaluate(() => window.trial.closes)).toBe(1);
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect(page.getByTestId('connection-status')).toContainText('Disconnected');
  await expect(page.getByTestId('device-summary')).toHaveCount(0);
  await expect(page.getByTestId('connection-recovery')).toContainText('USB disconnected.');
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

test('protects a staged overwrite through failed edits, cancelled refresh, partition changes and disconnect', async ({ page }) => {
  await connect(page, 'lfs-usb', undefined, 'ESP32-C6');
  const { panel, table, read, tabs } = await openFilesystem(page, 'LittleFS', 'ESP32-C6');
  await expect(table).toContainText('hello.txt');
  const original = await volumeBytes(page);
  const changed = Buffer.from('Local changes');
  const picker = panel.locator('.upload-picker input[type=file]');
  const comparison = page.getByRole('dialog').filter({ has: page.locator('.comparison') });
  const file = { name: 'hello.txt', mimeType: 'text/plain', buffer: changed };
  await picker.setInputFiles(file);
  await fsButton(comparison, 'Cancel').click();
  await expect(comparison).toHaveCount(0);
  await expect(panel).not.toContainText('Unsaved changes');
  await picker.setInputFiles(file);
  await fsButton(comparison, 'Confirm').click();
  await expect(comparison).toHaveCount(0);
  await expect(panel).toContainText('Unsaved changes');
  await picker.setInputFiles({ ...file, name: 'oversize.txt', buffer: Buffer.alloc(original.length + 1) });
  await expect(panel).toContainText('Could not apply this edit');
  await expect(table).not.toContainText('oversize.txt');
  await confirmMutation(page, read, 'Cancel');
  const scratch = tabs.filter({ hasText: 'scratch' });
  await confirmMutation(page, scratch, 'Cancel');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.first().getByTestId('partition-dirty')).toBeVisible();
  await confirmMutation(page, page.getByTestId('disconnect-btn'), 'Cancel');
  expect(await downloadBytes(page, table, 'hello.txt')).toEqual(changed);
  expect((await volumeBytes(page)).equals(original)).toBe(true);
  expect(await page.evaluate(() => window.trial.opens)).toBe(2);
  await confirmMutation(page, read, 'Confirm');
  await expect(panel).not.toContainText('Unsaved changes');
  await expect(table).toContainText('hello.txt');
  expect(await downloadBytes(page, table, 'hello.txt')).toEqual(Buffer.from('Hello, ESPStub!\n'));
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
});

test('Device dashboard copies the detected MAC and discloses hardware details on demand', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => { (window as Window & { copiedMac?: string }).copiedMac = text; },
      },
    });
  });
  await connect(page, 'usb', undefined, 'ESP32-C3');
  const summary = page.getByTestId('device-summary');
  await expect(summary.getByRole('heading', { level: 1 })).toHaveText('ESP32-C3');
  const metrics = summary.locator('header');
  for (const value of ['Wi-Fi', 'BLE', 'USB Serial/JTAG', '40 MHz']) await expect(metrics).toContainText(value);
  const copy = summary.getByRole('button', { name: 'Copy MAC address' });
  await copy.press('Enter');
  await expect(page.getByText('MAC address copied')).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { copiedMac?: string }).copiedMac)).toMatch(/^aa:bb:cc:dd:ee:ff$/i);
  const memory = summary.locator('details').filter({ hasText: 'Embedded Memory' });
  await expect(memory.locator('dl')).toBeVisible();
  await expect(memory.locator('dl')).toContainText('Flash ID');
  await memory.locator('summary').press('Enter');
  await expect(memory.locator('dl')).toBeHidden();
  expect(await page.evaluate(() => window.trial.opens)).toBe(1);
});

test('Hardware panels remember custom and fully collapsed layouts across connections', async ({ page }) => {
  await connect(page, 'usb', undefined, 'ESP32-C3');
  const dashboard = page.getByTestId('device-summary');
  const expanded = dashboard.locator('details[open] > summary');
  const panel = (name: string) => dashboard.locator('summary').filter({ hasText: name });
  await expect(expanded).toHaveText(['Package & Revision', 'Embedded Memory']);
  await panel('Package & Revision').click();
  await panel('Security').press('Space');
  await expect(expanded).toHaveText(['Embedded Memory', 'Security']);

  await page.getByTestId('disconnect-btn').click();
  await expect(dashboard).toHaveCount(0);
  await page.getByTestId('connect-btn').click();
  await expect(expanded).toHaveText(['Embedded Memory', 'Security']);
  await page.locator('.language-toggle-btn').click();
  await page.getByText('Français', { exact: true }).click();
  await expect(expanded).toHaveText(['Mémoire embarquée', 'Sécurité']);
  await panel('Mémoire embarquée').click();
  await panel('Sécurité').press('Enter');
  await expect(expanded).toHaveCount(0);

  await page.reload();
  await page.getByTestId('connect-btn').click();
  await expect(dashboard.locator('details > summary').first()).toBeVisible();
  await expect(expanded).toHaveCount(0);
});

test('Dashboard shortcuts only navigate and leave the selected port alone', async ({ page }) => {
  const forbidden = await connect(page, 'usb');
  const summary = page.getByTestId('device-summary');
  await expect(summary).toBeVisible();
  const activity = () => page.evaluate(() => {
    const { reads, opens, mutations } = window.trial;
    return { reads, opens, mutations };
  });
  const initial = await activity();
  const home = page.getByRole('navigation').getByText('Device Info', { exact: true });
  await summary.getByRole('button', { name: 'View partitions' }).click();
  await expect(page.getByRole('row', { name: /trial_factory/ })).toBeVisible();
  await home.click();
  await summary.getByRole('button', { name: 'Back up flash' }).click();
  await expect(page.getByTestId('tool-backup-full')).toBeEnabled();
  await home.click();
  await summary.getByRole('button', { name: 'Serial Monitor' }).click();
  await expect(page.locator('.monitor-shell')).toBeVisible();
  await home.click();
  const more = summary.getByRole('button', { name: 'More tools' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.press('Enter');
  const speed = summary.getByTestId('benchmark-open');
  await speed.press('Enter');
  await expect(page.getByTestId('benchmark-run')).toBeVisible();
  await expect(page.getByRole('dialog').locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(speed).toBeFocused();
  await summary.getByTestId('compare-backups').click();
  await expect(page.getByTestId('backup-1')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await more.click();
  await expect(summary.getByTestId('compare-backups')).toBeHidden();
  expect(await activity()).toEqual(initial);
  expect(forbidden).toEqual([]);
});

test('Mobile board controls fit the dashboard and expose clipboard errors', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await connect(page, 'usb', undefined, 'ESP32-C3');
  const dashboard = page.getByTestId('device-summary');
  await expect(dashboard).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await dashboard.getByTestId('copy-mac').press('Space');
  await expect(page.getByText('Couldn’t copy the MAC address.')).toBeVisible();
  await dashboard.getByTestId('more-tools').press('Enter');
  await page.locator('.language-toggle-btn').click();
  await page.getByText('Français', { exact: true }).click();
  await expect(dashboard.getByTestId('more-tools')).toContainText('Autres outils');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const buttons = dashboard.locator('.board-tools button');
    await expect(buttons).toHaveCount(6);
    for (const button of await buttons.all()) {
      const box = await button.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    expect(await dashboard.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

for (const scenario of ['usb', 'changed-board', 'cp2102-uart'] as const) {
  test('Offline compatibility checks a board and revalidates before staging on ' + scenario, async ({ page }) => {
    await page.addInitScript(installSerial, { scenario, target: 'ESP32-S3' });
    await page.goto('/');
    if (scenario === 'cp2102-uart') await selectBaud(page, 2000000);
    const buffer = Buffer.alloc(304);
    buffer.set([0xe9, 1, 2, 0x2f]);
    buffer.writeUInt32LE(0x40380000, 4);
    buffer.writeUInt16LE(9, 12);
    buffer.writeUInt32LE(0x3c000020, 24);
    buffer.writeUInt32LE(256, 28);
    buffer.writeUInt32LE(0xabcd5432, 32);
    buffer[303] = buffer.subarray(32, 288).reduce((v, b) => v ^ b, 0xef);
    await page.getByTestId('open-image').click();
    await page.getByTestId('image-file').locator('input[type=file]').setInputFiles({
      name: 'verify.bin', mimeType: 'application/octet-stream', buffer,
    });
    const activity = () => page.evaluate(() => [window.trial.requests, window.trial.mutations.length]);
    await expect(page.getByTestId('image-check')).toBeEnabled();
    expect(await activity()).toEqual([0, 0]);
    await page.getByTestId(scenario === 'usb' ? 'find-installed' : 'image-check').click();
    if (scenario === 'usb') {
      await expect(page.getByTestId('installed-1114112')).toContainText('Exact match', { timeout: 20000 });
      await expect(page.getByTestId('installed-2162688')).toContainText('Different firmware');
    }
    await expect(page.getByTestId('image-check-result')).toContainText('passed the checks');
    await expect(page.getByTestId('offline-notice')).toContainText('verify.bin');
    expect(await activity()).toEqual([1, 0]);
    await page.getByTestId('image-prepare-65536').click();
    if (scenario !== 'changed-board') {
      await expect(page.getByTestId('flash-offset-input').locator('input')).toHaveValue('0x10000');
      await expect(page.getByTestId('flash-program')).toBeEnabled();
      await expect(page.getByTestId('flash-erase-first').getByRole('checkbox')).not.toBeChecked();
    } else {
      await expect(page.getByTestId('device-summary')).toBeVisible();
      await page.getByText('Flash Tools', { exact: true }).click();
      await expect(page.getByTestId('flash-program')).toBeDisabled();
    }
    expect(await activity()).toEqual([2, 0]);
    if (scenario === 'cp2102-uart') {
      expect(await page.evaluate(() => window.trial.baudRates)).toEqual([...cp2102Rates, ...cp2102Rates]);
    }
  });
}

test('Board comparison reads matching content only on request', async ({ page }) => {
  const forbidden = await connect(page, 'flash-uart');
  const summary = page.getByTestId('device-summary');
  await summary.getByRole('button', { name: 'More tools' }).click();
  await summary.getByTestId('compare-backups').click();
  const buffer = flashImage();
  buffer[0xd042] ^= 1;
  await page.getByTestId('backup-1').locator('input[type=file]').setInputFiles({
    name: 'installed.bin', mimeType: 'application/octet-stream', buffer,
  });
  const activity = () => page.evaluate(() => [window.trial.opens, window.trial.mutations.length]);
  await page.getByTestId('compare-board').click();
  const diff = page.getByTestId('backup-diff');
  await expect(diff).toContainText('settings');
  expect(await activity()).toEqual([1, 0]);
  await page.getByTestId('compare-installed').click();
  await page.waitForFunction(() => Boolean(window.trial.resume));
  await resumeRead(page);
  await expect(diff).toContainText('Contents differ');
  await expect(diff).toContainText('Contents match');
  expect(await activity()).toEqual([2, 0]);
  expect(forbidden).toEqual([]);
});

test('idle USB unplugs stay quiet and only interrupted reads count towards repeated disconnects', async ({ page }) => {
  const forbidden = await connect(page, 'apps-unplug');
  const connectButton = page.getByTestId('connect-btn');
  const recovery = page.getByTestId('connection-recovery');
  const status = page.getByTestId('connection-status');
  for (let i = 0; i < 2; i++) {
    await expect(status).toContainText('ESP32-S3');
    await page.evaluate(() => window.trial.unplug());
    await expect(status).toContainText('Disconnected');
    await expect(page.getByTestId('device-summary')).toHaveCount(0);
    await expect(connectButton).toBeEnabled();
    await expect(recovery).toHaveCount(0);
    await expect(page.getByTestId('toast-container')).not.toBeVisible();
    await connectButton.click();
  }
  await openApps(page);
  await expect(recovery).toContainText('USB disconnected.');
  await recovery.getByRole('button', { name: 'Retry connection' }).click();
  await expect(status).toContainText('ESP32-S3');
  await openApps(page);
  await expect(recovery).toContainText('Repeated USB disconnects.');
  expect(forbidden).toEqual([]);
});

test('unplug with unsaved files explains the discarded edits without cable troubleshooting', async ({ page }) => {
  await connect(page, 'lfs-usb');
  const { panel, table } = await openFilesystem(page, 'LittleFS');
  await expect(table).toContainText('hello.txt');
  await panel.locator('.upload-picker input').setInputFiles({
    name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('local'),
  });
  await expect(panel).toContainText('Unsaved changes');
  await page.evaluate(() => window.trial.unplug());
  await expect(page.getByTestId('connect-btn')).toBeEnabled();
  await expect(page.getByTestId('connection-recovery')).toHaveCount(0);
  await expect(page.getByTestId('toast-container')).toContainText('Unsaved filesystem changes were discarded.');
  expect(await page.evaluate(() => window.trial.mutations)).toEqual([]);
});

for (const end of ['stop', 'timeout'] as const) {
  test('Serial Monitor shows USB recovery only for a failed reconnect on ' + end, async ({ page }) => {
    const { action, output, start, status, stop } = await openMonitor(page, 'monitor-usb');
    await page.getByRole('checkbox', { name: 'Reconnect to this USB port after reset' }).check();
    await start.click();
    await expect(output).toContainText('Boot 1');
    await action('Reset').click();
    await expect(output).toContainText('Boot 2');
    await page.evaluate(() => window.trial.unplug());
    await expect(status).toHaveText('Waiting for USB');
    if (end === 'stop') await stop.click();
    await expect(page.getByTestId('connect-btn')).toBeEnabled({ timeout: 12000 });
    if (end === 'stop') {
      await expect(page.getByTestId('connection-recovery')).toHaveCount(0);
      await expect(page.getByTestId('toast-container')).not.toBeVisible();
    } else {
      await expect(page.getByTestId('connection-recovery')).toContainText('USB disconnected.');
      await expect(page.getByTestId('toast-container')).toContainText('Could not reopen the selected port.');
    }
  });
}
