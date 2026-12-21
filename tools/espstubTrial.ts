// Linked only by the ESPStub development server. The application owns the port
// selection. inspectDevice owns open/reset, the single RAM upload and cleanup.
import { inspectDevice } from '../../ESPStub/client/src/assembly';
import { describeEsp32S3 } from '../src/services/chipMetadata/esp32s3';
import { buildSecurityFacts } from '../src/services/securityInfo';
import type { DeviceBackend, InspectS3 } from '../src/services/deviceBackend';

export const inspectS3: InspectS3 = async (port, signal, log) => {
  log('Inspecting ESP32-S3 with ESPStub in read-only mode.');
  const snapshot = await inspectDevice(port, (direction, message) => {
    if (direction === 'info') log(message);
  }, { signal });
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
