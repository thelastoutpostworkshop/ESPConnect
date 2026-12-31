import { computed, ref, shallowRef, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FlashChange, FlashSnapshot, InspectionReader } from '../services/deviceBackend';
import type { AlertType, EraseFlashPayload, FlashPartitionOption, ProgressDialogState } from '../types/flash-firmware';
import { transferMeter } from '../utils/flashFeedback';
import { connectionLabel } from '../utils/connectionLabel';
import { FirmwareTargetError, fitsFlash, flashNumber, sectorSize } from '../utils/flashProgram';

interface ProgrammingContext {
  reader: Readonly<Ref<InspectionReader | null>>;
  baud: Readonly<Ref<number | null>>;
  blocked: Readonly<Ref<boolean>>;
  maintenanceBusy: Ref<boolean>;
  inProgress: Ref<boolean>;
  dialog: ProgressDialogState;
  eraseStatus: Ref<string | null>;
  eraseStatusType: Ref<AlertType>;
  confirm(options: {
    title: string; message: string; confirmText: string; cancelText: string; destructive: boolean;
  }): Promise<boolean>;
  describeImpact(offset: number, length: number): string;
  refresh(snapshot: FlashSnapshot): void;
  failure(message: string): Promise<void>;
}

const hex = (value: number) => '0x' + value.toString(16).toUpperCase();

export function useFlashProgramming(context: ProgrammingContext) {
  const { t } = useI18n();
  const { reader, dialog, maintenanceBusy, inProgress, eraseStatus, eraseStatusType } = context;
  const capacity = computed(() => reader.value?.programmer?.capacity);
  const file = shallowRef<File | null>(null);
  const fileKey = ref(0);
  const restoring = computed(() => !!file.value && file.value.size === capacity.value);
  const status = ref<string | null>(null);
  const statusType = ref<AlertType>('info');
  const stopDisabled = ref(false);
  let active: AbortController | null = null;
  let confirming = false;

  function selectFile(selected: File | null) {
    status.value = null;
    file.value = null;
    if (!selected) return;
    // Never mistake a truncated or differently sized Download Entire Flash image for a partial write.
    const backup = /^flash_0x0_(0x[0-9a-f]+)(?: \(\d+\))?\.bin$/i.exec(selected.name);
    if (backup && (Number(backup[1]) !== selected.size || selected.size !== capacity.value)) {
      status.value = t('flashFirmware.programming.backupMismatch');
      statusType.value = 'warning';
      return;
    }
    if (!/\.bin$/i.test(selected.name) || !selected.size || selected.size > (capacity.value ?? 0)) {
      status.value = t('flashFirmware.programming.fileError');
      statusType.value = 'warning';
      return;
    }
    file.value = selected;
  }

  function reset() {
    fileKey.value++;
    selectFile(null);
  }

  function stop() {
    if (!active || stopDisabled.value) return;
    stopDisabled.value = true;
    dialog.label = t('flashFirmware.programming.stopping') + ' · ' + connectionLabel(context.baud.value);
    active.abort();
  }

  async function run(
    operation: { kind: 'erase'; offset: number; length: number } |
      { kind: 'write' | 'restore'; file: File; offset: number; eraseFirst: boolean },
    title: string, message: string, confirmText: string,
  ) {
    const current = reader.value;
    const programmer = current?.programmer;
    if (!programmer || active || confirming || context.blocked.value) return;
    const connection = connectionLabel(context.baud.value);
    const entire = operation.kind === 'restore' || (operation.kind === 'write' && operation.eraseFirst);
    const length = operation.kind === 'erase' ? operation.length : operation.file.size;
    const impact = context.describeImpact(entire ? 0 : operation.offset, entire ? programmer.capacity : length);
    confirming = true;
    let approved: boolean;
    try {
      approved = await context.confirm({
        title, confirmText, cancelText: t('dialogs.cancel'), destructive: true,
        message: [message, impact, t('flashFirmware.programming.caution'), connection].join('\n\n'),
      });
    } finally {
      confirming = false;
    }
    if (!approved || reader.value !== current || context.blocked.value ||
        connection !== connectionLabel(context.baud.value)) return;

    const erasing = operation.kind === 'erase';
    const result = erasing ? eraseStatus : status;
    const resultType = erasing ? eraseStatusType : statusType;
    const action = t(erasing ? 'flashFirmware.progress.erasingFlash' :
      operation.kind === 'restore' ? 'flashFirmware.programming.restoring' : 'flashFirmware.programming.writing');
    const controller = new AbortController();
    active = controller;
    maintenanceBusy.value = true;
    inProgress.value = true;
    stopDisabled.value = false;
    result.value = null;
    const meter = transferMeter();
    Object.assign(dialog, { visible: true, transfer: undefined, value: 0, indeterminate: true, label: action + ' · ' + connection });
    let verified = false;
    try {
      let change: FlashChange;
      if (operation.kind === 'erase') {
        change = operation;
      } else {
        let bytes: Uint8Array;
        try {
          bytes = new Uint8Array(await operation.file.arrayBuffer());
          if (bytes.length !== operation.file.size) throw new Error('Incomplete file');
        } catch {
          statusType.value = 'error';
          status.value = t('flashFirmware.programming.fileError');
          return;
        }
        if (reader.value !== current || controller.signal.aborted) return;
        change = operation.kind === 'restore'
          ? { kind: 'restore', bytes }
          : { kind: 'write', offset: operation.offset, bytes, eraseFirst: operation.eraseFirst };
      }

      const { verifiedBytes, snapshot } = await programmer.run(change, controller.signal, progress => {
        if (reader.value !== current || controller.signal.aborted) return;
        const { phase, completed, total } = progress;
        dialog.value = Math.floor(completed * 100 / total);
        verified = phase === 'refresh';
        dialog.indeterminate = verified;
        dialog.transfer = verified ? undefined : meter(completed, total);
        stopDisabled.value = verified || completed === total;
        const label = verified ? t('flashFirmware.programming.refreshing') :
          action + ' ' + t('flashFirmware.programming.progress', {
            done: completed.toLocaleString(), total: total.toLocaleString(),
          });
        dialog.label = label + ' · ' + connection;
      });
      if (reader.value !== current) {
        // Disconnect may have closed the old reader while refresh was in flight.
        await snapshot.reader?.close();
        return;
      }
      context.refresh(snapshot);
      resultType.value = 'success';
      result.value = t('flashFirmware.programming.verified', { size: verifiedBytes.toLocaleString() }) + ' · ' + connection;
    } catch (error) {
      if (reader.value !== current) return;
      if (error instanceof FirmwareTargetError) {
        // File validation happened before importing a writer or opening a port.
        statusType.value = 'warning';
        status.value = t('flashFirmware.programming.targetMismatch');
        return;
      }
      const key = verified ? 'refreshFailed' : controller.signal.aborted ? 'stopped' : 'failed';
      await context.failure(t('flashFirmware.programming.' + key));
    } finally {
      active = null;
      inProgress.value = false;
      maintenanceBusy.value = false;
      stopDisabled.value = false;
      dialog.visible = false;
      dialog.indeterminate = false;
    }
  }

  function write(offsetText: string, eraseFirst: boolean, partition?: FlashPartitionOption) {
    const offset = flashNumber(offsetText);
    const binary = file.value;
    const size = capacity.value;
    statusType.value = 'warning';
    if (!size || !binary || !fitsFlash(offset, binary.size, size)) {
      status.value = t('flashFirmware.programming.fileError');
      return;
    }
    if (!restoring.value && partition && (offset !== partition.offset || binary.size > partition.size)) {
      status.value = t('flashFirmware.programming.presetRange');
      return;
    }
    const kind = restoring.value ? 'restore' : 'write';
    const action = t(restoring.value ? 'flashFirmware.programming.restore' : 'flashFirmware.firmware.flashButton');
    const prompt = t(restoring.value ? 'flashFirmware.programming.restoreMessage' : 'flashFirmware.programming.writeMessage', {
      file: binary.name, size: binary.size.toLocaleString(), offset: hex(offset),
    });
    const warning = eraseFirst && !restoring.value ? '\n\n' + t('flashFirmware.programming.eraseFirst') : '';
    return run({ kind, file: binary, offset, eraseFirst }, action, prompt + warning, action);
  }

  function erase(payload: EraseFlashPayload, partition?: FlashPartitionOption) {
    const size = capacity.value;
    if (!size) return;
    const mode = payload.mode;
    eraseStatusType.value = 'warning';
    if (mode === 'partition' && !partition) {
      eraseStatus.value = t('flashFirmware.backup.status.partitionRequired');
      return;
    }
    const offset = mode === 'region' ? flashNumber(payload.offset) : mode === 'full' ? 0 : partition?.offset;
    const length = mode === 'region' ? flashNumber(payload.length) : mode === 'full' ? size : partition?.size;
    if (offset == null || length == null || !fitsFlash(offset, length, size)) {
      eraseStatus.value = t('flashFirmware.inspection.invalidRange');
      return;
    }
    if (offset % sectorSize || length % sectorSize) {
      eraseStatus.value = t('flashFirmware.programming.alignment');
      return;
    }
    const scope = mode === 'partition' ? 'erasePartition' : mode === 'region' ? 'eraseRegion' : 'erase';
    const title = t('flashFirmware.backup.' + scope + 'ConfirmTitle');
    const prompt = t('flashFirmware.backup.' + scope + 'ConfirmMessage', {
      label: partition?.baseLabel ?? hex(offset) + ' – ' + hex(offset + length - 1),
      offset: hex(offset), size: partition?.sizeText, length: length.toLocaleString(),
    });
    return run({ kind: 'erase', offset, length }, title, prompt, t('flashFirmware.backup.eraseConfirmButton'));
  }

  return { capacity, file, fileKey, restoring, status, statusType, stopDisabled, selectFile, reset, write, erase, stop };
}
