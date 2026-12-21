import { computed, ref, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LittlefsDetails } from '../types/littlefs';
import type { InspectionReader, LittlefsReadResult } from '../services/deviceBackend';
import { SPIFFS_VIEWER_MAX_BYTES } from '../constants/filesystems';
import { formatBytes } from '../utils/formatBytes';
import type { useLittlefsManager } from './useFilesystemManagers';

type Issue = Exclude<LittlefsReadResult, { status: 'ok' }> | { status: 'tooLarge' };

// Keep the directory tree and at most one file per selection. Never construct a
// writable WASM client or estimate free space from the number of bytes inspected.
export function useLittlefsInspection(
  manager: ReturnType<typeof useLittlefsManager>,
  reader: Readonly<Ref<InspectionReader | null>>,
  blocked: Readonly<Ref<boolean>>,
  onConnectionFailure: () => Promise<void>,
) {
  const { t } = useI18n();
  const { littlefsState: state, littlefsLoadCancelRequested: stopping, littlefsLoadingDialog: dialog } = manager;
  const details = ref<LittlefsDetails | null>(null);
  const usage = computed(() => {
    if (!details.value) return undefined;
    const { blockSize, blockCount, usedBlocks } = details.value;
    const capacityBytes = blockCount * blockSize;
    const usedBytes = usedBlocks * blockSize;
    return { capacityBytes, usedBytes, freeBytes: capacityBytes - usedBytes };
  });
  const issue = ref<Issue | null>(null);
  const error = computed(() => {
    const problem = issue.value;
    if (!problem) return null;
    if (problem.status === 'otherFormat') return t('filesystem.inspection.otherFormat', { fs: problem.format });
    return t(`filesystem.inspection.${problem.status}`, { limit: formatBytes(SPIFFS_VIEWER_MAX_BYTES) });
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

  function cancel() {
    if (!active) return;
    stopping.value = true;
    active.abort();
  }

  async function read(path?: string, preview = false): Promise<Uint8Array | undefined> {
    const device = reader.value;
    const offset = state.selectedId;
    if (!device || offset === null || active || blocked.value || !device.canReadFilesystem(offset)) return;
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
      const result = await device.readLittlefs({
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
      await onConnectionFailure();
    } finally {
      active = null;
      state.loading = false;
      dialog.visible = false;
      stopping.value = false;
    }
  }

  return { read, clear, cancel, error, details, usage };
}
