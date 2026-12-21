import { computed, ref, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FatfsDetails } from '../types/filesystem';
import type { LittlefsDetails } from '../types/littlefs';
import type { InspectionReader, FilesystemReadResult } from '../services/deviceBackend';
import { SPIFFS_VIEWER_MAX_BYTES } from '../constants/filesystems';
import { formatBytes } from '../utils/formatBytes';
import type { useFatfsManager, useLittlefsManager } from './useFilesystemManagers';

type Issue = Exclude<FilesystemReadResult, { status: 'ok' }> | { status: 'tooLarge' };

// Keep the directory tree and at most one file per selection. Never construct a
// writable WASM client or estimate free space from the number of bytes inspected.
export function useFilesystemInspection(
  manager: ReturnType<typeof useLittlefsManager | typeof useFatfsManager>,
  reader: Readonly<Ref<InspectionReader | null>>,
  blocked: Readonly<Ref<boolean>>,
  onConnectionFailure: (expected: string) => Promise<void>,
) {
  const { t } = useI18n();
  const littlefs = 'littlefsState' in manager;
  const expectedFormat = littlefs ? 'littlefs' : 'fatfs';
  const expected = littlefs ? 'LittleFS' : 'FATFS';
  const state = littlefs ? manager.littlefsState : manager.fatfsState;
  const stopping = littlefs ? manager.littlefsLoadCancelRequested : manager.fatfsLoadCancelRequested;
  const dialog = littlefs ? manager.littlefsLoadingDialog : manager.fatfsLoadingDialog;
  const details = ref<LittlefsDetails | FatfsDetails | null>(null);
  const usage = computed(() => {
    const info = details.value;
    if (!info) return undefined;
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
  let cached: { path: string; bytes: Uint8Array } | null = null;

  function clear() {
    details.value = null;
    state.error = null;
    issue.value = null;
    cached = null;
    state.files = [];
    state.currentPath = '/';
    state.loadCancelled = false;
  }

  function select(offset: number | null) {
    if (offset !== state.selectedId) clear();
    state.selectedId = offset;
  }

  function navigate(path: string) {
    if (!state.loading && (path === '/' || state.files.some(f => f.type === 'dir' && f.path === path))) {
      state.currentPath = path;
    }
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
    const selected = path === undefined ? undefined : state.files.find(f => f.type === 'file' && f.path === path);
    if (path === undefined) {
      clear();
    } else {
      if (!selected) return;
      if (preview && selected.size > SPIFFS_VIEWER_MAX_BYTES) {
        issue.value = { status: 'tooLarge' };
        return;
      }
      if (cached?.path === path) return cached.bytes;
    }

    const controller = new AbortController();
    const { signal } = controller;
    active = controller;
    const current = () => device === reader.value && offset === state.selectedId;
    state.loading = true;
    dialog.visible = true;
    // Capacity is an upper bound, not a transfer total. Show bytes instead of a false percentage.
    dialog.value = 0;
    dialog.label = t('dialogs.connectingToDevice');
    try {
      const result = await device.readFilesystem({
        expectedFormat,
        offset, path, signal,
        onProgress(bytesRead) {
          if (current() && !signal.aborted) dialog.label = t('filesystem.inspection.progress', { size: formatBytes(bytesRead) });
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
        cached = { path: selected.path, bytes: result.bytes };
      }
      state.files = result.entries;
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

  return { read, select, navigate, clear, cancel, error, details, usage };
}
