import { reactive, ref, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { partitionArchive } from '../utils/partitionArchive';
import { transferMeter } from '../utils/flashFeedback';
import { connectionLabel } from '../utils/connectionLabel';
import type { FlashRange, InspectionReader } from '../services/deviceBackend';
import type { AlertType, FlashPartitionOption, ProgressDialogState } from '../types/flash-firmware';

type FlashInspection =
  | { mode: 'md5'; offset: string; length: string; fromTable: boolean }
  | { mode: 'manual'; offset: string; length: string }
  | { mode: 'compare'; partitions: readonly [FlashPartitionOption]; bytes: Uint8Array }
  | { mode: 'entire' }
  | { mode: 'partition' | 'all-partitions' | 'archive' | 'used-flash'; partitions: readonly FlashPartitionOption[] };

interface FlashFile extends FlashRange {
  name: string;
  label: string;
}

const defaultReadLimit = 0x1000000; // 24-bit flash addressing.
const hex = (value: number) => '0x' + value.toString(16).toUpperCase();

function parseBytes(input: string) {
  const value = input?.trim() ?? '';
  return /^(?:0x[0-9a-f]+|[0-9]+)$/i.test(value) ? Number(value) : NaN;
}

function flashTargets(request: FlashInspection, capacity: number): FlashFile[] {
  if (request.mode === 'entire') {
    return [{ offset: 0, length: capacity, name: `flash_0x0_${hex(capacity)}.bin`, label: '' }];
  }
  if (request.mode === 'manual' || request.mode === 'md5') {
    const offset = parseBytes(request.offset);
    const length = parseBytes(request.length);
    return [{ offset, length, name: `manual_flash_region_${hex(offset)}_${hex(length)}.bin`, label: hex(offset) }];
  }
  const options = request.partitions;
  if (!options.length) return [];
  if (request.mode === 'used-flash') {
    // Include the bootloader, table and gaps so this image preserves every relative offset.
    const offset = Math.min(...options.map(option => option.offset));
    const end = Math.max(...options.map(option => option.offset + option.size));
    return [{ offset, length: end - offset, name: `used_flash_${hex(offset)}.bin`, label: hex(offset) }];
  }
  return options.map(({ offset, size, baseLabel, offsetHex }) => ({
    offset, length: size, label: baseLabel, name: `${baseLabel}_${offsetHex}.bin`,
  }));
}

// Reuse the existing Flash Tools dialogs while the reader owns the serial session.
export function useFlashInspection(
  reader: Readonly<Ref<InspectionReader | null>>,
  blocked: Readonly<Ref<boolean>>,
  maintenanceBusy: Ref<boolean>,
  capacity: Readonly<Ref<number | null>>,
  baud: Readonly<Ref<number | null>>,
  save: (name: string, data: Uint8Array) => void,
  onFailure: () => Promise<void>,
) {
  const { t } = useI18n();
  const md5Result = ref<string | null>(null);
  const md5Connection = ref('');
  const md5Status = ref<string | null>(null);
  const md5StatusType = ref<AlertType>('info');
  const flashReadStatus = ref<string | null>(null);
  const flashReadStatusType = ref<AlertType>('info');
  const downloadProgress = reactive<ProgressDialogState>({ visible: false, value: 0, label: '' });
  const downloadCancelRequested = ref(false);
  const computingMd5 = ref(false);
  let active: AbortController | null = null;
  let connection = '';

  function stopInspection() {
    if (!active || active.signal.aborted) return;
    downloadCancelRequested.value = true;
    downloadProgress.label = t('flashFirmware.inspection.stopping') + ' · ' + connection;
    active.abort();
  }

  async function inspectFlash(request: FlashInspection) {
    const { mode } = request;
    const device = reader.value;
    if (!device || active || blocked.value || maintenanceBusy.value) return;
    const checksum = mode === 'md5';
    const status = checksum ? md5Status : flashReadStatus;
    const statusType = checksum ? md5StatusType : flashReadStatusType;
    if (checksum) md5Result.value = null;
    status.value = null;
    statusType.value = 'warning';

    const size = capacity.value ?? 0;
    const readLimit = device.flashReadLimit ?? defaultReadLimit;
    const files = flashTargets(request, size);
    if (!size || (size > readLimit && files.some(({ offset, length }) => offset + length > readLimit))) {
      status.value = t('flashFirmware.inspection.unsupported', { limit: readLimit / (1024 * 1024) });
      return;
    }
    if (!files.length || files.some(({ offset, length }) =>
      !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0 || length > size - offset)) {
      status.value = t('flashFirmware.inspection.invalidRange');
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    active = controller;
    const current = () => reader.value === device && active === controller;
    maintenanceBusy.value = true;
    computingMd5.value = checksum;
    downloadCancelRequested.value = false;
    // Capture the link at session start so changing the selector later cannot relabel a result.
    connection = connectionLabel(baud.value);
    const rate = baud.value?.toLocaleString();
    const total = files.reduce((sum, file) => sum + file.length, 0);
    const preparing = checksum
      ? t('flashFirmware.inspection.calculating', { size: total.toLocaleString() })
      : t('flashFirmware.progress.preparingDownload');
    downloadProgress.label = preparing + ' · ' + connection;
    const meter = transferMeter();
    downloadProgress.transfer = undefined;
    downloadProgress.value = 0;
    downloadProgress.indeterminate = true;
    downloadProgress.visible = true;
    try {
      if (checksum) {
        const result = await device.flashMd5(files[0], request.fromTable, signal);
        if (!current()) return;
        signal.throwIfAborted();
        md5Connection.value = connection;
        md5Result.value = result;
        return;
      }

      const result = await device.readFlash({
        ...(mode === 'entire'
          ? { mode: 'entire' as const }
          : { mode: 'regions' as const, ranges: files, fromTable: mode !== 'manual' }),
        signal,
        onProgress({ rangeIndex, bytesRead, totalBytes }) {
          if (!current() || signal.aborted) return;
          const target = mode === 'entire'
            ? t('flashFirmware.inspection.pass', { number: rangeIndex + 1 })
            : files[rangeIndex].label;
          downloadProgress.transfer = meter(bytesRead, totalBytes);
          downloadProgress.indeterminate = false;
          downloadProgress.value = Math.min(100, Math.floor(bytesRead * 100 / totalBytes));
          downloadProgress.label = t(rate ? 'flashFirmware.inspection.progress' : 'dialogs.usbReadProgress', {
            target, baud: rate, read: bytesRead.toLocaleString(), total: totalBytes.toLocaleString(),
          });
        },
      });
      // Hold the whole batch until verification and port cleanup have succeeded.
      if (!current()) return;
      signal.throwIfAborted();
      try {
        if (request.mode === 'compare') {
          const bytes = request.bytes;
          const equal = result[0].length === bytes.length && result[0].every((b, i) => b === bytes[i]);
          statusType.value = equal ? 'success' : 'warning';
          status.value = t(equal ? 'backupUx.same' : 'backupUx.different', { name: request.partitions[0].label });
          return;
        }
        if (mode === 'archive') {
          save('partitions.zip', partitionArchive(request.partitions, result));
        } else {
          files.forEach((file, index) => save(file.name, result[index]));
        }
        statusType.value = 'success';
        status.value = (mode === 'archive'
          ? t('flashUx.archiveSaved', { count: files.length })
          : t('flashFirmware.inspection.complete', { count: files.length, size: total.toLocaleString() })) + ' · ' + connection;
      } catch {
        statusType.value = 'error';
        status.value = t('flashFirmware.inspection.saveFailed') + ' · ' + connection;
      }
    } catch (cause) {
      if (!current()) return;
      if (signal.aborted && cause === signal.reason) {
        status.value = t(checksum ? 'flashFirmware.inspection.md5Cancelled' : 'flashFirmware.inspection.cancelled') + ' · ' + connection;
      } else {
        await onFailure();
      }
    } finally {
      active = null;
      maintenanceBusy.value = false;
      downloadCancelRequested.value = false;
      downloadProgress.visible = false;
      downloadProgress.indeterminate = false;
      computingMd5.value = false;
    }
  }

  return {
    md5Result, md5Connection, md5Status, md5StatusType, flashReadStatus, flashReadStatusType,
    downloadProgress, downloadCancelRequested, computingMd5, inspectFlash, stopInspection,
  };
}
