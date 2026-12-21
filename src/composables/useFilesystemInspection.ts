import { computed, reactive, ref, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FatfsDetails, SpiffsDetails } from '../types/filesystem';
import type { LittlefsDetails, LittlefsEntry } from '../types/littlefs';
import type { InspectionReader, FilesystemReadResult } from '../services/deviceBackend';
import { SPIFFS_VIEWER_MAX_BYTES } from '../constants/filesystems';
import { formatBytes } from '../utils/formatBytes';
import type { useFatfsManager, useLittlefsManager, useSpiffsManager } from './useFilesystemManagers';

type Issue = Exclude<FilesystemReadResult, { status: 'ok' }> | { status: 'tooLarge' };

type Manager = ReturnType<typeof useLittlefsManager | typeof useFatfsManager | typeof useSpiffsManager>;

function inspectionTarget(manager: Manager) {
  if ('spiffsState' in manager) {
    return {
      expectedFormat: 'spiffs', expected: 'SPIFFS', state: manager.spiffsState,
      // The legacy SPIFFS manager uses a flat list. Only the inspector infers directories.
      tree: reactive({ files: [] as LittlefsEntry[], currentPath: '/' }),
      stopping: manager.spiffsLoadCancelRequested, dialog: manager.spiffsLoadingDialog,
    } as const;
  }
  if ('littlefsState' in manager) {
    return {
      expectedFormat: 'littlefs', expected: 'LittleFS', state: manager.littlefsState, tree: manager.littlefsState,
      stopping: manager.littlefsLoadCancelRequested, dialog: manager.littlefsLoadingDialog,
    } as const;
  }
  return {
    expectedFormat: 'fatfs', expected: 'FATFS', state: manager.fatfsState, tree: manager.fatfsState,
    stopping: manager.fatfsLoadCancelRequested, dialog: manager.fatfsLoadingDialog,
  } as const;
}

// SPIFFS provides a complete snapshot. LittleFS and FATFS fetch one file on demand.
// Never construct a writable WASM client or infer free space from bytes inspected.
export function useFilesystemInspection(
  manager: Manager,
  reader: Readonly<Ref<InspectionReader | null>>,
  blocked: Readonly<Ref<boolean>>,
  onConnectionFailure: (expected: string) => Promise<void>,
) {
  const { t } = useI18n();
  const { expectedFormat, expected, state, tree, stopping, dialog } = inspectionTarget(manager);
  const details = ref<LittlefsDetails | FatfsDetails | SpiffsDetails | null>(null);
  const usage = computed(() => {
    const info = details.value;
    if (!info || 'pageSize' in info) return undefined;
    // FAT capacity is its data area. LittleFS allocates metadata within its block pool.
    const fat = 'fatBits' in info;
    const unit = fat ? info.sectorSize * info.sectorsPerCluster : info.blockSize;
    const capacityBytes = (fat ? info.clusterCount : info.blockCount) * unit;
    const usedBytes = (fat ? info.usedClusters : info.usedBlocks) * unit;
    return { capacityBytes, usedBytes, freeBytes: capacityBytes - usedBytes };
  });
  const issue = ref<Issue | null>(null);
  const error = computed(() => {
    const problem = issue.value;
    if (!problem) return null;
    if (problem.status === 'otherFormat') return t('filesystem.inspection.otherFormat', { fs: problem.format, expected });
    return t(`filesystem.inspection.${problem.status}`, { expected, limit: formatBytes(SPIFFS_VIEWER_MAX_BYTES) });
  });
  let active: AbortController | null = null;
  let cached: ReadonlyMap<string, Uint8Array> | undefined;

  function clear() {
    details.value = null;
    state.error = null;
    issue.value = null;
    cached = undefined;
    tree.files = [];
    tree.currentPath = '/';
    state.loadCancelled = false;
  }

  function select(offset: number | null) {
    if (offset !== state.selectedId) clear();
    state.selectedId = offset;
  }

  function navigate(path: string) {
    if (!state.loading && (path === '/' || tree.files.some(f => f.type === 'dir' && f.path === path))) {
      tree.currentPath = path;
    }
  }

  function navigateUp() {
    navigate(tree.currentPath.slice(0, tree.currentPath.lastIndexOf('/')) || '/');
  }

  function cancel() {
    if (!active) return;
    stopping.value = true;
    active.abort();
  }

  async function read(path?: string, preview = false): Promise<Uint8Array | undefined> {
    const device = reader.value;
    const offset = state.selectedId;
    if (!device || offset === null || active || blocked.value || !device.canReadFilesystem(offset, expectedFormat)) return;
    issue.value = null;
    state.error = null;
    const selected = path === undefined ? undefined : tree.files.find(f => f.type === 'file' && f.path === path);
    if (path === undefined) {
      clear();
    } else {
      if (!selected) return;
      if (preview && selected.size > SPIFFS_VIEWER_MAX_BYTES) {
        issue.value = { status: 'tooLarge' };
        return;
      }
      const bytes = cached?.get(path);
      if (bytes !== undefined || expectedFormat === 'spiffs') return bytes;
    }

    const controller = new AbortController();
    const { signal } = controller;
    active = controller;
    const current = () => device === reader.value && offset === state.selectedId;
    state.loading = true;
    dialog.visible = true;
    dialog.value = 0;
    dialog.label = t('dialogs.connectingToDevice');
    try {
      const result = await device.readFilesystem({
        expectedFormat,
        offset, path, signal,
        onProgress(bytesRead, totalBytes) {
          if (!current() || signal.aborted) return;
          dialog.label = t('filesystem.inspection.progress', { size: formatBytes(bytesRead) });
          // Only SPIFFS visits every block, so only its scan has a known total.
          if (expectedFormat === 'spiffs' && totalBytes) dialog.value = 100 * bytesRead / totalBytes;
        },
      });
      if (!current()) return;
      signal.throwIfAborted();
      if (result.status !== 'ok') {
        clear();
        issue.value = result;
        return;
      }

      // The installed app can change files between resets. Only serve the requested
      // file if the fresh inventory still agrees with the one the user browsed.
      if (selected) {
        const fresh = result.entries.find(f => f.path === selected.path);
        if (fresh?.type !== 'file' || fresh.size !== selected.size || result.bytes?.length !== fresh.size) {
          clear();
          issue.value = { status: 'changed' };
          return;
        }
        cached = new Map([[selected.path, result.bytes]]);
      } else {
        cached = result.cachedFiles;
      }
      tree.files = result.entries;
      details.value = result.details;
      return result.bytes;
    } catch (cause) {
      if (!current()) return;
      if (signal.aborted && cause === signal.reason) {
        // A cancelled file read can be retried from the same directory.
        state.loadCancelled = path === undefined;
        return;
      }
      await onConnectionFailure(expected);
    } finally {
      active = null;
      state.loading = false;
      dialog.visible = false;
      stopping.value = false;
    }
  }

  return { read, select, navigate, navigateUp, tree, clear, cancel, error, details, usage };
}
