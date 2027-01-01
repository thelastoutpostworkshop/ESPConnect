import { parseTable } from './offlineParts';
// Linked only by the ESPStub development server. The application owns the port
// selection. Assisted classic connections transfer UART ownership to the reader.
import { createEsp32Session, inspectDevice as detectDevice, usesRomBaudChange, type DeviceInspection, type Esp32Session } from '../../ESPStub/client/src/auto';
import * as esp32 from '../../ESPStub/client/src/esp32';
import * as esp8266 from '../../ESPStub/client/src/esp8266';
import * as esp32Diagnostics from '../../ESPStub/client/src/esp32-diagnostics';
import * as s3 from '../../ESPStub/client/src/assembly';
import * as h2 from '../../ESPStub/client/src/h2';
import * as c3 from '../../ESPStub/client/src/c3';
import * as c6 from '../../ESPStub/client/src/c6';
import * as s3Diagnostics from '../../ESPStub/client/src/diagnostics';
import * as h2Diagnostics from '../../ESPStub/client/src/h2-diagnostics';
import * as c3Diagnostics from '../../ESPStub/client/src/c3-diagnostics';
import * as c6Diagnostics from '../../ESPStub/client/src/c6-diagnostics';
import { RegisterTestRefusedError, RegisterRestoreError } from '../../ESPStub/client/src/diagnostics';
import {
  flashProgramCapacity, flashReadLimit, isReadableNvsPartition, isReadableFilesystemPartition, uartBaudRates,
  type Log, type ScanOptions,
} from '../../ESPStub/client/src/assembly';
import { Timeout } from '../../ESPStub/client/src/serial';
import { monitorSerialPort } from '../src/services/serialMonitor';
import { DEFAULT_ROM_BAUD } from '../src/constants/usb';
import { filesystemEditor, filesystemView, type FilesystemCommit } from './espstubFilesystem';
import { nvsDetails } from './espstubNvs';
import { applyAppHeader, createAppPartition } from '../src/utils/applications';
import type { ApplicationInspection } from '../src/types/app-partitions';
import { describeEsp32, IMAGE_CHIP_ID as ESP32 } from '../src/services/chipMetadata/esp32';
import { describeEsp8266, CHIP_NAME as ESP8266_FAMILY, FAMILY_ID as ESP8266 } from '../src/services/chipMetadata/esp8266';
import { describeEsp32S3, IMAGE_CHIP_ID as S3 } from '../src/services/chipMetadata/esp32s3';
import { describeEsp32H2, IMAGE_CHIP_ID as H2 } from '../src/services/chipMetadata/esp32h2';
import { describeEsp32C3, IMAGE_CHIP_ID as C3 } from '../src/services/chipMetadata/esp32c3';
import { describeEsp32C6, IMAGE_CHIP_ID as C6 } from '../src/services/chipMetadata/esp32c6';
import { buildEsp32SecurityFacts, buildSecurityFacts } from '../src/services/securityInfo';
import { partitionImage, validatePartitionImages } from './espstubFirmware';
import { maxProgramBytes, planFlash, sectorSize } from '../src/utils/flashProgram';
import type { DeviceBackend, FilesystemRequest, FlashProgrammer, InspectionReader, InspectBoard } from '../src/services/deviceBackend';

// Detect once. Every later session uses the chip-specific entry point, including
// the refresh after a write. A different chip on the same port must fail in ROM.
type TrialDevice = (esp8266.DeviceInspection | esp32.DeviceInspection | s3.DeviceInspection | h2.DeviceInspection | c3.DeviceInspection | c6.DeviceInspection)
  & Pick<DeviceInspection, 'esp32Details'>;
type TrialScan = esp32.Scan | s3.Scan | h2.Scan | c3.Scan | c6.Scan;
// ESP8266 has raw flash access only. It has no ESP-IDF partition or register workflows.
const supportedChipIds = [ESP8266, ESP32, S3, H2, C3, C6] as const;
const esp32Targets = {
  [ESP32]: {
    inspector: esp32,
    diagnostics: esp32Diagnostics,
    registers: esp32Diagnostics.esp32Registers,
    loadWriter: () => import('../../ESPStub/client/src/esp32-programmer'),
  },
  [S3]: {
    inspector: s3,
    diagnostics: s3Diagnostics,
    registers: s3Diagnostics.s3Registers,
    loadWriter: () => import('../../ESPStub/client/src/programmer'),
  },
  [H2]: {
    inspector: h2,
    diagnostics: h2Diagnostics,
    registers: h2Diagnostics.h2Registers,
    loadWriter: () => import('../../ESPStub/client/src/h2-programmer'),
  },
  [C3]: {
    inspector: c3,
    diagnostics: c3Diagnostics,
    registers: c3Diagnostics.c3Registers,
    loadWriter: () => import('../../ESPStub/client/src/c3-programmer'),
  },
  [C6]: {
    inspector: c6,
    diagnostics: c6Diagnostics,
    registers: c6Diagnostics.c6Registers,
    loadWriter: () => import('../../ESPStub/client/src/c6-programmer'),
  },
};

const formatNames = { littlefs: 'LittleFS', fatfs: 'FATFS', spiffs: 'SPIFFS' } as const;

function appDetails({ applications, applicationReads, ota }: TrialScan): ApplicationInspection {
  if (!applications || !applicationReads || !ota) throw new Error('Incomplete application inspection');
  // Encrypted or malformed entries have no prefix. Never pair these arrays by index.
  const prefixes = new Map(applicationReads.map(({ offset, bytes }) => [offset, bytes]));
  const apps = applications.map(app => {
    const card = createAppPartition(app);
    if (app.status === 'identified' || app.status === 'no-descriptor' || app.status === 'invalid-descriptor') {
      const header = prefixes.get(app.offset);
      if (!header || header.length < 8) throw new Error('Missing application header');
      applyAppHeader(card, header, app.status === 'identified' ? app : null);
    } else if (app.status === 'erased-prefix') {
      card.erasedPrefix = true;
    }
    return card;
  });

  if (ota.status === 'selected') {
    const selected = apps.find(app => app.offset === ota.offset && app.subtype === 0x10 + ota.slot);
    if (!selected) throw new Error('OTA selection does not match the application layout');
    return {
      apps,
      ota: { status: 'selected', slotLabel: selected.slotLabel, offset: ota.offset, sequence: ota.sequence },
    };
  }
  const status = ota.status === 'no-slots' ? 'absent' : ota.status;
  return { apps, ota: { status: status === 'absent' || status === 'no-selection' ? status : 'unavailable' } };
}

function requireTrialTarget(device: DeviceInspection): asserts device is TrialDevice {
  const id = device.metadata.chipId;
  if (!supportedChipIds.some(chipId => chipId === id) || device.security.chipId !== id) {
    throw new DOMException('Unsupported ROM chip ID', 'NotSupportedError');
  }
  if (id === ESP8266 && (device.transport !== 'uart' || device.table.status !== 'unavailable' ||
      device.table.reason !== 'unsupported')) throw new Error('Unexpected ESP8266 inspection');
}

function describeDevice({ metadata, mac, esp32Details }: TrialDevice) {
  switch (metadata.chipId) {
    case ESP8266: return describeEsp8266({
      description: metadata.chipName,
      features: ['WiFi', 'Single Core', '160MHz', ...(metadata.embeddedFlash ? ['Embedded Flash'] : [])],
      macAddress: mac, crystalFreq: metadata.crystalFreq, chipRevision: undefined,
    });
    case ESP32: return describeEsp32({ ...metadata, ...esp32Details, macAddress: mac });
    case S3: return describeEsp32S3({ ...metadata, macAddress: mac });
    case H2: return describeEsp32H2({ ...metadata, macAddress: mac });
    case C3: return describeEsp32C3({ ...metadata, macAddress: mac });
    case C6: return describeEsp32C6({ ...metadata, macAddress: mac });
  }
}

// Some UART boards miss direct high-speed SYNC even in download mode.
// Only the ROM entry uses 115200. The selected rate applies to the RAM transfer.
function uartRates(port: SerialPort, rate: typeof uartBaudRates[number]) {
  return usesRomBaudChange(port.getInfo())
    ? { uartSyncBaudRate: DEFAULT_ROM_BAUD, uartBaudRate: rate } as const
    : { uartSyncBaudRate: rate };
}

function createReader(
  port: SerialPort,
  device: TrialDevice,
  log: Log,
  selectedRate: () => (typeof uartBaudRates)[number],
  assistReset?: ScanOptions['assistReset'],
  connection?: Esp32Session,
): InspectionReader {
  const portState = () => connection?.active ? 'Session retained.' : 'Port released.';
  const { table, mac, jedec } = device;
  const readLimit = flashReadLimit(device.metadata.chipId, jedec);
  const esp32Target = device.metadata.chipId === ESP8266 ? null : esp32Targets[device.metadata.chipId];
  const inspector = esp32Target?.inspector ?? esp8266;
  const layout = table.status === 'ok'
    ? { tableOffset: table.tableOffset, expectedTable: table.bytes.slice() }
    : null;
  const entries = table.status === 'ok' ? table.entries : [];

  // Raw reads remain useful on a blank device. Only layout-based requests need a table.
  const controller = new AbortController();
  const { signal } = controller;
  const identity = { expectedMac: mac, expectedJedec: jedec };
  const nvsOffsets = new Set(entries
    .filter(entry => layout && isReadableNvsPartition(entry, layout.tableOffset, readLimit))
    .map(entry => entry.offset));
  // Use the same Connect snapshot for the menus and the read guard. A label or
  // subtype alone cannot establish the format, and FAT32 is not readable here.
  // Candidate lengths come only from the verified table, never from a UI request.
  const readOnly = new Set(entries.filter(entry => entry.readOnly).map(entry => entry.offset));
  const candidates = new Map<number, number>();
  const erased = new Map<number, { backedUp: boolean }>();
  const formats = new Map<number, FilesystemRequest['expectedFormat']>();
  for (const entry of entries) {
    if (!layout || !isReadableFilesystemPartition(entry, layout.tableOffset, readLimit)) continue;
    const format = entry.detectedFilesystem;
    if (format === 'unverified') candidates.set(entry.offset, entry.size);
    if (format === 'spiffs' || format === 'littlefs' ||
        (format === 'fatfs' && (entry.fatBits === 12 || entry.fatBits === 16))) {
      formats.set(entry.offset, format);
    }
  }
  let pending: Promise<unknown> | null = null;
  let retired = false;

  // One owner covers the entire operation, including reset, cancellation and port cleanup.
  async function exclusive<T>(run: () => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    if (retired) throw new Error('Flash snapshot has expired');
    if (pending) throw new Error('Another device operation is already in progress');
    const operation = Promise.resolve().then(run);
    pending = operation;
    try {
      return await operation;
    } finally {
      pending = null;
    }
  }

  function session<T>(
    fromTable: boolean,
    cancel: AbortSignal | undefined,
    run: (options: Pick<ScanOptions, 'expectedMac' | 'expectedJedec' | 'tableOffset' | 'expectedTable' |
      'signal' | 'uartSyncBaudRate' | 'uartBaudRate' | 'assistReset' | 'session' | 'log'>) => Promise<T>,
  ): Promise<T> {
    return exclusive(async () => {
      const active = cancel ? AbortSignal.any([signal, cancel]) : signal;
      active.throwIfAborted();
      if (fromTable && !layout) throw new Error('Partition table unavailable');
      const rates = uartRates(port, selectedRate());
      const result = await run({
        ...identity, ...(fromTable && layout), signal: active, ...rates, assistReset, session: connection, log,
      });
      active.throwIfAborted();
      return result;
    });
  }

  function read(
    options: Pick<ScanOptions, 'firmware' | 'nvs' | 'filesystems' | 'onFilesystemProgress'>,
    cancel?: AbortSignal,
  ) {
    if (!esp32Target) throw new Error('Partition inspection unavailable');
    return session<TrialScan>(true, cancel, settings => esp32Target.inspector.inspect(port, log, { ...settings, ...options }));
  }

  // An inspector may recognize a capacity encoding the assembly writer cannot use.
  const capacity = flashProgramCapacity(jedec, device.metadata.chipId);
  const programmer: FlashProgrammer | null =
    !esp32Target || device.security.chipId === ESP8266 || device.security.unknownFlags ||
      !capacity || capacity !== device.metadata.flashBytes || capacity > readLimit || capacity > maxProgramBytes ? null : {
      capacity, chipId: device.metadata.chipId,
      partitionTable: bytes => partitionImage(bytes, capacity),
      async run(change, cancel, onProgress) {
        validatePartitionImages(change, capacity, entries);
        const operations = planFlash(change, capacity, device.metadata.chipId, entries);
        return session(Boolean(layout), cancel, async settings => {
          // A failed write can also change the layout. Never reuse the old reader after an attempt.
          retired = true;
          const { programFlash } = await esp32Target.loadWriter();
          const { signal, uartSyncBaudRate, uartBaudRate } = settings;
          log('info', 'Starting a verified flash operation with the separate ESPStub writer.');
          const { verifiedBytes } = await programFlash(port, operations, {
            ...settings, ...identity,
            onProgress({ phase, completed, total }) {
              if (phase === 'verify') onProgress({ phase, completed, total });
            },
          });
          onProgress({ phase: 'refresh', completed: verifiedBytes, total: verifiedBytes });
          log('info', 'Flash verified. Inspecting the updated partition table.');
          const updated = await esp32Target.inspector.inspectDevice(port, log, {
            signal, expectedMac: mac, uartSyncBaudRate, uartBaudRate, assistReset,
            detectFilesystems: 'signatures', session: connection,
          });
          requireTrialTarget(updated);
          if (updated.metadata.chipId !== device.metadata.chipId || updated.jedec !== jedec ||
              updated.transport !== device.transport || updated.security.unknownFlags) {
            throw new Error('Device changed after programming');
          }
          return {
            verifiedBytes,
            snapshot: {
              reader: createReader(port, updated, log, selectedRate, assistReset, connection),
              flashBytes: updated.metadata.flashBytes,
              table: updated.table,
            },
          };
        });
      },
    };

  // Initialization and ordinary edits have the same device, table and whole-region guards.
  function commitFilesystem(offset: number, name: string): FilesystemCommit {
    if (!esp32Target || readOnly.has(offset)) throw new Error('Read-only partition');
    return (original, writes, progress) =>
      session(true, undefined, async settings => {
        const { programFlash, FlashRegionChangedError } = await esp32Target.loadWriter();
        if (!FlashRegionChangedError) throw new Error('ESPStub lacks guarded programming');
        try {
          const result = await programFlash(port, writes, {
            ...settings, ...identity, expectedRegion: { offset, bytes: original },
            onRegionCheck: (done, total) => progress('check', done, total),
            onProgress({ phase, completed, total }) {
              if (phase === 'verify') progress('verify', completed, total);
            },
          });
          if (result.verifiedBytes !== writes.length * sectorSize) throw new Error('Incomplete filesystem write');
          log('info', `${name}: verified ${result.verifiedBytes} bytes in changed sectors. ${portState()}`);
          return 'saved' as const;
        } catch (error) {
          if (error instanceof FlashRegionChangedError) return 'changed' as const;
          // A failed acknowledgement may follow an erase. Do not reuse this reader.
          retired = true;
          throw error;
        }
      });
  }

  return {
    monitor(request) {
      return exclusive(async () => {
        signal.throwIfAborted();
        if (request.signal.aborted) return 'stopped';
        await connection?.close('monitor');
        signal.throwIfAborted();
        const exit = await monitorSerialPort(port, {
          ...request,
          baudRate: device.transport === 'usb' ? 115200 : request.baudRate,
          signal: AbortSignal.any([signal, request.signal]),
        });
        if (exit === 'closeFailed') retired = true;
        return exit;
      });
    },
    get portRetained() { return !!connection?.active; },
    flashReadLimit: readLimit,
    programmer,
    // These sessions use the ROM directly. No flash layout or RAM upload is needed.
    diagnostics: !esp32Target ? null : {
      registers: esp32Target.registers,
      read(address) {
        return session(false, undefined, ({ signal, uartSyncBaudRate }) =>
          esp32Target.diagnostics.readRegister(port, address, {
            expectedMac: mac, signal, uartSyncBaudRate, assistReset, session: connection, log,
          }));
      },
      async test(address, value, mask) {
        try {
          const result = await session(false, undefined, ({ signal, uartSyncBaudRate }) =>
            esp32Target.diagnostics.writeRegister(port, address, value, { mask, expectedMac: mac, signal, uartSyncBaudRate, assistReset, session: connection, log }));
          return { status: 'ok', ...result };
        } catch (error) {
          if (error instanceof RegisterTestRefusedError) return { status: 'refused' };
          if (error instanceof RegisterRestoreError) return { status: 'restoreFailed' };
          throw error;
        }
      },
    },
    async readFlash(request) {
      const { onProgress, signal: cancel } = request;
      log('info', request.mode === 'entire' ? 'Reading the entire flash twice for verification.' : 'Reading flash regions.');
      const files = await session(request.mode === 'regions' && request.fromTable, cancel, async settings => {
        const options = { ...settings, onProgress };
        if (request.mode === 'entire') {
          const { bytes } = await inspector.backupFlash(port, options);
          if (bytes.length !== device.metadata.flashBytes) throw new Error('Incorrect flash backup size');
          return [bytes];
        }
        const reads = await inspector.readFlashRanges(port, request.ranges, options);
        if (reads.length !== request.ranges.length || reads.some(({ offset, bytes }, i) =>
          offset !== request.ranges[i].offset || bytes.length !== request.ranges[i].length)) {
          throw new Error('Incomplete flash download');
        }
        return reads.map(({ bytes }) => bytes);
      });
      log('info', `Flash read complete. ${files.length} region(s). ${portState()}`);
      return files;
    },
    async flashMd5({ offset, length }, fromTable, cancel) {
      log('info', `Computing flash MD5 on the device for ${length} bytes.`);
      const digest = await session(fromTable, cancel, settings => inspector.flashMd5(port, offset, length, settings));
      log('info', `Flash MD5 complete. ${portState()}`);
      return digest;
    },
    async readApplications() {
      log('info', 'Reading application headers and OTA selection.');
      const scan = await read({ firmware: true });
      const result = appDetails(scan);
      log('info', `Read ${result.apps.length} application partitions. OTA: ${scan.ota?.status}. ${portState()}`);
      return result;
    },
    canReadNvs: offset => nvsOffsets.has(offset),
    async readNvs(offset) {
      if (!nvsOffsets.has(offset)) throw new Error('Invalid NVS partition selection');
      log('info', 'Reading the selected NVS partition.');
      const { nvs } = await read({
        nvs: { partitionOffset: offset, includeValues: true, includeLayout: true },
      });
      if (nvs?.length !== 1 || nvs[0].offset !== offset) throw new Error('Unexpected NVS partition response');
      log('info', `NVS inspection: ${nvs[0].status}. ${portState()}`);
      return nvsDetails(nvs[0]);
    },
    async checkErased(offset, cancel) {
      const length = candidates.get(offset);
      if (!length) throw new Error('Invalid erased partition selection');
      log('info', `Checking ${length} bytes at 0x${offset.toString(16)} for erased flash.`);
      const empty = await session(true, cancel, settings => inspector.isErased(port, offset, length, settings));
      if (empty) erased.set(offset, { backedUp: false });
      else erased.delete(offset);
      log('info', `Partition ${empty ? 'is erased' : 'contains data'}. ${portState()}`);
      return empty;
    },
    async filesystemCreator(offset) {
      const size = candidates.get(offset);
      const snapshot = erased.get(offset);
      if (!layout || !size || !snapshot) throw new Error('No verified erased partition');
      function requireCurrent() {
        signal.throwIfAborted();
        if (retired || erased.get(offset) !== snapshot) throw new Error('Erased partition snapshot expired');
      }
      const { formatsForSize, emptyFilesystem } = await import('./espstubCreate');
      requireCurrent();
      const writable = !!programmer && !readOnly.has(offset) && offset + size <= programmer.capacity;
      // The confirmed snapshot is exactly this many FF bytes, including all unused space.
      const blank = () => new Uint8Array(size).fill(0xff);
      return {
        formats: formatsForSize(size),
        writable,
        get backedUp() { return snapshot.backedUp; },
        backup(download) {
          requireCurrent();
          download(blank());
          snapshot.backedUp = true;
        },
        async prepare(kind) {
          requireCurrent();
          const { image, writes, detected, format } = await emptyFilesystem(kind, offset, size);
          requireCurrent();
          const commit = writable ? commitFilesystem(offset, formatNames[format]) : undefined;
          return {
            download: () => image.slice(),
            detected,
            changedSectors: writes.length,
            save: !commit ? undefined : async progress => {
              requireCurrent();
              if (!snapshot.backedUp) throw new Error('Back up the partition before saving');
              const result = await commit(blank(), writes, progress);
              erased.delete(offset);
              if (result === 'saved') {
                candidates.delete(offset);
                formats.set(offset, format);
              }
              return result;
            },
          };
        },
      };
    },
    canReadFilesystem: (offset, format) => formats.get(offset) === format,
    async readFilesystem({ expectedFormat, offset, signal: cancel, onProgress }) {
      if (formats.get(offset) !== expectedFormat) throw new Error('Invalid filesystem partition selection');
      const name = formatNames[expectedFormat];
      log('info', `Reading the selected ${name} partition.`);
      const { filesystems: volumes } = await read({
        filesystems: { partitionOffset: offset, expectedFormat, snapshot: true, includeImage: true },
        onFilesystemProgress: ({ bytesRead, totalBytes }) => onProgress(bytesRead, totalBytes),
      }, cancel);
      if (volumes?.length !== 1 || volumes[0].offset !== offset) throw new Error('Unexpected filesystem response');
      const { format, status, bytesRead, size, image } = volumes[0];
      log('info', `${name} inspection: ${status}, ${bytesRead} bytes. ${portState()}`);
      if (status === 'detected' && format !== 'unknown' && format !== expectedFormat) {
        return { status: 'otherFormat', format: formatNames[format] };
      }
      if (format !== expectedFormat || (status !== 'ok' && status !== 'empty')) {
        return { status: status === 'corrupt' ? 'corrupt' : 'unavailable' };
      }
      const view = filesystemView(volumes[0], size);
      const partition = entries.find(p => p.offset === offset);
      if (!image || !programmer || readOnly.has(offset) || !layout || !partition || size !== partition.size || image.length !== size ||
          offset + size > programmer.capacity || !isReadableFilesystemPartition(partition, layout.tableOffset, readLimit)) {
        return { status: 'ok', ...view };
      }
      const editor = filesystemEditor(format, offset, image, view, commitFilesystem(offset, name));
      return { status: 'ok', ...view, editor };
    },
    async close() {
      controller.abort();
      // Wait for any active operation and port cleanup before allowing reconnect.
      await pending?.catch(() => {});
      await connection?.close();
    },
  };
}

export const inspectBoard: InspectBoard = async (
  port, signal, log, selectedBaud, promptReset,
) => {
  // Use the current preference for each transfer. Native USB ignores the UART rate.
  function selectedRate() {
    const value = selectedBaud();
    const rate = uartBaudRates.find(candidate => candidate === value);
    if (!rate) throw new RangeError('Unsupported UART baud rate');
    return rate;
  }
  log('Detecting chip with ESPStub in read-only mode.');
  let lastCommand = 'SYNC';
  const onLog: Log = (direction, message) => {
    if (direction === 'info') log(message);
    if (direction === 'tx') lastCommand = message.split(' · ')[0];
  };
  // Only classic ESP32 connections that used the BOOT dialog retain the inspector.
  const connection = promptReset ? createEsp32Session(port) : undefined;
  // Only boards that needed help during Connect get the same fallback on later
  // sessions. Each new UART entry still attempts automatic synchronization first.
  let assisted = false;
  const assistReset = promptReset && (async (abort?: AbortSignal) => {
    await promptReset(abort);
    assisted = true;
  });
  const snapshot = await detectDevice(port, onLog, {
    // ESPStub can support additional chips before this adapter has their metadata and tools.
    signal, supportedChipIds, includeEsp32Details: true, detectFilesystems: 'signatures',
    ...uartRates(port, selectedRate()), assistReset, session: connection,
  }).catch(error => {
    if (error instanceof Timeout) {
      log(`Device inspection timed out during ${lastCommand}.`);
      throw new DOMException('Device inspection timed out', 'TimeoutError');
    }
    if (error instanceof Error && (error.message === 'Unsupported ROM chip ID' ||
        error.message === 'Unsupported ESPStub serial interface')) {
      throw new DOMException(error.message, 'NotSupportedError');
    }
    throw error;
  });
  try {
    signal.throwIfAborted();
    requireTrialTarget(snapshot);
    const { metadata, mac, security, jedec, table } = snapshot;
    const { chipName, flashBytes } = metadata;
    const flashSize = flashBytes === undefined ? null : flashBytes >= 1024 * 1024
      ? `${flashBytes / (1024 * 1024)}MB`
      : `${flashBytes / 1024}KB`;

    const owner = connection?.active ? connection : undefined;
    log(`Flash JEDEC 0x${jedec.toString(16).padStart(6, '0')} · ${flashBytes ?? 'unknown'} bytes.`);
    log(`ESPStub ${chipName} ${snapshot.transport} inspection complete. ${owner
      ? 'Inspector connected. The application is paused until disconnect or Serial Monitor.'
      : 'Port released.'}`);
    if (table.status === 'ok') {
      log(`Partition table at 0x${table.tableOffset.toString(16)}, ${table.entries.length} entries, checksum ${table.checksum}.`);
    } else if (table.reason === 'unsupported') {
      log('Skipping ESP-IDF partition discovery for ESP8266. Raw flash reads are available.');
    } else {
      log(`Partition table unavailable (${table.reason}). Device identity verified.`);
    }
    return {
      esp: {
        chipName: metadata.chipId === ESP8266 ? ESP8266_FAMILY : chipName,
        chipId: metadata.chipId,
        macAddress: mac,
        flashSize,
        securityFacts: security.chipId === ESP8266 ? [] : security.chipId === ESP32
          ? buildEsp32SecurityFacts(security)
          : buildSecurityFacts(security, chipName),
      },
      metadata: describeDevice(snapshot),
      transport: snapshot.transport,
      reader: createReader(port, snapshot, onLog, selectedRate, assisted ? promptReset : undefined, owner),
      flashId: jedec,
      flashBytes,
      table,
    };
  } catch (error) {
    await connection?.close();
    throw error;
  }
};

export const deviceBackend: DeviceBackend = {
  kind: 'espstub',
  uartBaudRates,
  requestPort: (filters = []) => navigator.serial.requestPort({ filters }),
  parseTable,
  openImage: async file => (await import('./offlineImage')).openImage(file),
  inspect: inspectBoard,
};
