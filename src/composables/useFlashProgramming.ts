import { computed, ref, shallowRef, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { firmwareIssue, hex, inspectFirmware, singleImageIssue, type FirmwareRow, type FlashLayout, type FirmwareSource } from '../utils/firmware';
import type { FlashChange, FlashRange, FlashSnapshot, InspectionReader } from '../services/deviceBackend';
import type { AlertType, EraseFlashPayload, FlashPartitionOption, ProgressDialogState } from '../types/flash-firmware';
import { transferMeter } from '../utils/flashFeedback';
import { connectionLabel } from '../utils/connectionLabel';
import { FirmwareTableError, FirmwareTargetError, fitsFlash, flashNumber, sectorSize } from '../utils/flashProgram';

interface ProgrammingContext {
  reader: Readonly<Ref<InspectionReader | null>>;
  baud: Readonly<Ref<number | null>>;
  blocked: Readonly<Ref<boolean>>;
  maintenanceBusy: Ref<boolean>;
  inProgress: Ref<boolean>;
  dialog: ProgressDialogState;
  eraseStatus: Ref<string | null>;
  eraseStatusType: Ref<AlertType>;
  offset: Readonly<Ref<string>>;
  layout(): FlashLayout;
  confirm(options: {
    ranges: FlashRange[];
    writes: FlashRange[];
    title: string; message: string; confirmText: string; cancelText: string; destructive: boolean;
  }): Promise<boolean>;
  describeImpact(offset: number, length: number): string;
  refresh(snapshot: FlashSnapshot): void;
  failure(message: string): Promise<void>;
}

export function useFlashProgramming(context: ProgrammingContext) {
  const { t } = useI18n();
  const { reader, dialog, maintenanceBusy, inProgress, eraseStatus, eraseStatusType } = context;
  const capacity = computed(() => reader.value?.programmer?.capacity);
  const rows = shallowRef<FirmwareRow[]>([]);
  let sources: FirmwareSource[] = [];
  let revision = 0;
  const issue = computed(() => {
    if (!rows.value.length || !capacity.value) return;
    return rows.value.length > 1 ? firmwareIssue(rows.value, capacity.value, context.layout())
      : singleImageIssue(rows.value[0], flashNumber(context.offset.value), capacity.value, context.layout());
  });
  const fileKey = ref(0);
  const restoring = ref(false);
  const status = ref<string | null>(null);
  const statusType = ref<AlertType>('info');
  const stopDisabled = ref(false);
  let active: AbortController | null = null;
  let confirming = false;

  async function selectFiles(files: File[]) {
    const id = ++revision;
    const current = reader.value;
    const programmer = current?.programmer;
    status.value = null;
    rows.value = [];
    sources = [];
    restoring.value = false;
    if (!programmer || !files.length) return;
    statusType.value = 'warning';
    for (const file of files) {
      const backup = /^flash_0x0_(0x[0-9a-f]+)(?: \(\d+\))?\.bin$/i.exec(file.name);
      if (backup && (Number(backup[1]) !== file.size || file.size !== programmer.capacity || files.length !== 1)) {
        status.value = t('flashFirmware.programming.backupMismatch');
        return;
      }
    }
    if (files.some(file => !/\.bin$/i.test(file.name) || !file.size) ||
        files.reduce((total, file) => total + file.size, 0) > programmer.capacity) {
      status.value = t('flashFirmware.programming.fileError');
      return;
    }
    restoring.value = files.length === 1 && files[0].size === programmer.capacity;
    // Pin the exact bytes shown in the preview through confirmation.
    try {
      const inputs: FirmwareSource[] = [];
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (revision !== id || reader.value !== current) return;
        if (bytes.length !== file.size) throw new Error('Incomplete file');
        inputs.push({ name: file.name, bytes, table: programmer.partitionTable(bytes) });
      }
      rows.value = inspectFirmware(inputs, programmer.chipId, programmer.capacity, context.layout());
      sources = inputs;
    } catch {
      if (revision !== id || reader.value !== current) return;
      restoring.value = false;
      statusType.value = 'error';
      status.value = t('flashFirmware.programming.fileError');
    }
  }

  function setOffset(index: number, offset: string) {
    if (active || confirming) return;
    rows.value = rows.value.map((row, i) => i === index ? { ...row, offset } : row);
  }

  function reset() {
    fileKey.value++;
    void selectFiles([]);
  }

  function stop() {
    if (!active || stopDisabled.value) return;
    stopDisabled.value = true;
    dialog.label = t('flashFirmware.programming.stopping') + ' · ' + connectionLabel(context.baud.value);
    active.abort();
  }

  async function run(
    operation: FlashChange,
    title: string, message: string, confirmText: string,
  ) {
    const current = reader.value;
    const programmer = current?.programmer;
    if (!programmer || active || confirming || context.blocked.value) return;
    const connection = connectionLabel(context.baud.value);
    const selected = rows.value;
    const ranges = operation.kind === 'batch'
      ? operation.images.map(image => ({ offset: image.offset, length: image.bytes.length }))
      : operation.kind === 'restore' || (operation.kind === 'write' && operation.eraseFirst)
        ? [{ offset: 0, length: programmer.capacity }]
        : [{ offset: operation.offset, length: operation.kind === 'erase' ? operation.length : operation.bytes.length }];
    const impact = ranges.map(({ offset, length }, i) => {
      const description = context.describeImpact(offset, length);
      return operation.kind === 'batch' ? selected[i].name + '\n' + description : description;
    }).join('\n\n');
    confirming = true;
    let approved: boolean;
    try {
      approved = await context.confirm({
        writes: operation.kind === 'erase' ? [] : operation.kind === 'write'
          ? [{ offset: operation.offset, length: operation.bytes.length }] : ranges,
        ranges, title, confirmText, cancelText: t('dialogs.cancel'), destructive: true,
        message: [message, impact, t('flashFirmware.programming.caution'), connection].join('\n\n'),
      });
    } finally {
      confirming = false;
    }
    if (!approved || reader.value !== current || rows.value !== selected || context.blocked.value ||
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
      const { verifiedBytes, snapshot } = await programmer.run(operation, controller.signal, progress => {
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
      if (error instanceof FirmwareTargetError || error instanceof FirmwareTableError) {
        // File validation happened before importing a writer or opening a port.
        statusType.value = 'warning';
        status.value = t(error instanceof FirmwareTableError ? 'firmwareUx.tableError' : 'flashFirmware.programming.targetMismatch');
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
    const binary = rows.value[0];
    const size = capacity.value;
    statusType.value = 'warning';
    if (issue.value) return;
    if (rows.value.length > 1) {
      if (!size) return;
      const images = rows.value.map((row, i) => ({ bytes: sources[i].bytes, offset: flashNumber(row.offset) }));
      const title = t('firmwareUx.program', { count: images.length });
      return run({ kind: 'batch', images }, title, t('firmwareUx.confirm'), title);
    }
    if (!size || !binary || !fitsFlash(offset, binary.length, size)) {
      status.value = t('flashFirmware.programming.fileError');
      return;
    }
    if (!restoring.value && partition && (offset !== partition.offset || binary.length > partition.size)) {
      status.value = t('flashFirmware.programming.presetRange');
      return;
    }
    const kind = restoring.value ? 'restore' : 'write';
    const action = t(restoring.value ? 'flashFirmware.programming.restore' : 'flashFirmware.firmware.flashButton');
    const prompt = t(restoring.value ? 'flashFirmware.programming.restoreMessage' : 'flashFirmware.programming.writeMessage', {
      file: binary.name, size: binary.length.toLocaleString(), offset: hex(offset),
    });
    const warning = eraseFirst && !restoring.value ? '\n\n' + t('flashFirmware.programming.eraseFirst') : '';
    const bytes = sources[0].bytes;
    return run(kind === 'restore' ? { kind, bytes } : { kind, offset, eraseFirst, bytes }, action, prompt + warning, action);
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

  return { capacity, rows, issue, setOffset, fileKey, restoring, status, statusType, stopDisabled, selectFiles, reset, write, erase, stop };
}
