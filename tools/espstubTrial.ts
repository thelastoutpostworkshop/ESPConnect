// Linked only by the ESPStub development server. The application owns the port
// selection. inspectDevice owns open/reset, the single RAM upload and cleanup.
import {
  inspect, inspectDevice, isReadableNvsPartition, isReadableFilesystemPartition, FilesystemFileNotFoundError,
  type DeviceInspection, type Log, type Scan, type ScanOptions,
} from '../../ESPStub/client/src/assembly';
import { nvsDetails } from './espstubNvs';
import { applyAppHeader, createAppPartition } from '../src/utils/applications';
import type { ApplicationInspection } from '../src/types/app-partitions';
import { describeEsp32S3 } from '../src/services/chipMetadata/esp32s3';
import { buildSecurityFacts } from '../src/services/securityInfo';
import type { DeviceBackend, InspectionReader, InspectS3 } from '../src/services/deviceBackend';

function appDetails({ applications, applicationReads, ota }: Scan): ApplicationInspection {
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

function createReader(port: SerialPort, device: DeviceInspection, log: Log): InspectionReader | null {
  const { table, mac, jedec } = device;
  if (table.status !== 'ok') return null;

  // Hold the permission and identity only. Each operation opens and releases the port itself.
  const controller = new AbortController();
  const { signal } = controller;
  const identity = {
    expectedMac: mac,
    expectedJedec: jedec,
    tableOffset: table.tableOffset,
    expectedTable: table.bytes.slice(),
  };
  const nvsOffsets = new Set(table.entries
    .filter(entry => isReadableNvsPartition(entry, table.tableOffset))
    .map(entry => entry.offset));
  const filesystemOffsets = new Set(table.entries
    .filter(entry => isReadableFilesystemPartition(entry, table.tableOffset))
    .map(entry => entry.offset));
  let pending: Promise<Scan> | null = null;

  async function read(
    options: Pick<ScanOptions, 'firmware' | 'nvs' | 'filesystems' | 'onFilesystemProgress'>,
    cancel?: AbortSignal,
  ) {
    // Cancelling a transfer leaves the authorized port usable for another request.
    const active = cancel ? AbortSignal.any([signal, cancel]) : signal;
    active.throwIfAborted();
    if (pending) throw new Error('An inspection is already in progress');
    pending = inspect(port, log, { ...identity, ...options, signal: active });
    try {
      const scan = await pending;
      active.throwIfAborted();
      return scan;
    } finally {
      pending = null;
    }
  }

  return {
    async readApplications() {
      log('info', 'Reading application headers and OTA selection.');
      const scan = await read({ firmware: true });
      const result = appDetails(scan);
      log('info', `Read ${result.apps.length} application partitions. OTA: ${scan.ota?.status}. Port released.`);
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
      log('info', `NVS inspection: ${nvs[0].status}. Port released.`);
      return nvsDetails(nvs[0]);
    },
    canReadFilesystem: offset => filesystemOffsets.has(offset),
    async readLittlefs({ offset, path, signal: cancel, onProgress }) {
      if (!filesystemOffsets.has(offset)) throw new Error('Invalid filesystem partition selection');
      log('info', path ? 'Reading a LittleFS file.' : 'Reading LittleFS directories.');
      let scan: Scan;
      try {
        scan = await read({
          filesystems: {
            partitionOffset: offset,
            expectedFormat: 'littlefs',
            files: path === undefined ? [] : [{ offset, path }],
          },
          onFilesystemProgress: ({ bytesRead }) => onProgress(bytesRead),
        }, cancel);
      } catch (error) {
        if (error instanceof FilesystemFileNotFoundError) return { status: 'changed' };
        throw error;
      }
      const volumes = scan.filesystems;
      if (volumes?.length !== 1 || volumes[0].offset !== offset) throw new Error('Unexpected filesystem response');
      const { format, status, version, littlefs, entries, files, bytesRead } = volumes[0];
      log('info', `LittleFS inspection: ${status}, ${bytesRead} bytes. Port released.`);
      if (status === 'detected' && (format === 'spiffs' || format === 'fatfs')) {
        return { status: 'otherFormat', format: format === 'spiffs' ? 'SPIFFS' : 'FATFS' };
      }
      if (format !== 'littlefs' || (status !== 'ok' && status !== 'empty')) {
        return { status: status === 'corrupt' ? 'corrupt' : 'unavailable' };
      }
      if (!version || !littlefs || files.length !== (path === undefined ? 0 : 1) || files[0]?.path !== path) {
        throw new Error('Incomplete LittleFS response');
      }
      return {
        status: 'ok',
        details: { version, ...littlefs },
        entries: entries.map(entry => ({ ...entry, name: entry.path.slice(entry.path.lastIndexOf('/') + 1) })),
        bytes: files[0]?.bytes,
      };
    },
    async close() {
      controller.abort();
      // The read caller handles errors. Wait for ESPStub's reset and close before allowing reconnect.
      await pending?.catch(() => {});
    },
  };
}

export const inspectS3: InspectS3 = async (port, signal, log) => {
  log('Inspecting ESP32-S3 with ESPStub in read-only mode.');
  const onLog: Log = (direction, message) => {
    if (direction === 'info') log(message);
  };
  const snapshot = await inspectDevice(port, onLog, { signal });
  signal.throwIfAborted();
  const { metadata, mac, security, jedec, table } = snapshot;
  const { chipName, flashBytes } = metadata;
  const flashSize = flashBytes === undefined ? null : flashBytes >= 1024 * 1024
    ? `${flashBytes / (1024 * 1024)}MB`
    : `${flashBytes / 1024}KB`;

  log(`ESPStub ${snapshot.transport} inspection complete. Port released.`);
  if (table.status === 'ok') {
    log(`Partition table at 0x${table.tableOffset.toString(16)}, ${table.entries.length} entries, checksum ${table.checksum}.`);
  } else {
    log(`Partition table unavailable (${table.reason}). Device identity verified.`);
  }
  return {
    esp: {
      chipName,
      chipId: metadata.chipId,
      macAddress: mac,
      flashSize,
      securityFacts: buildSecurityFacts(security, chipName),
    },
    metadata: describeEsp32S3({ ...metadata, macAddress: mac }),
    reader: createReader(port, snapshot, onLog),
    flashId: jedec,
    flashBytes,
    table,
  };
};

export const deviceBackend: DeviceBackend = {
  kind: 'espstub',
  requestPort: (filters = []) => navigator.serial.requestPort({ filters }),
  inspect: inspectS3,
};
