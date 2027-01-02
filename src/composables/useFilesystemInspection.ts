import { computed, reactive, ref, shallowRef, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FatfsDetails, SpiffsDetails } from '../types/filesystem';
import type { LittlefsDetails, LittlefsEntry, LittlefsUploadPayload } from '../types/littlefs';
import type { InspectionReader, FilesystemReadResult, FilesystemEditor, FilesystemEdit, FilesystemView } from '../services/deviceBackend';
import { SPIFFS_VIEWER_MAX_BYTES } from '../constants/filesystems';
import { connectionLabel } from '../utils/connectionLabel';
import { planVolumeOperation, type VolumeOperation } from '../utils/volumeTools';
import { sectorSize } from '../utils/flashProgram';
import { formatBytes } from '../utils/formatBytes';
import { folderArchive, maxTextSize, selectedEntries, type Replacement } from '../utils/filesystemTools';
import { filesystemChanges, filesystemSnapshot, undoFile, type ImageChange, type PendingChange } from '../utils/filesystemChanges';
import { useFilesystemHistory, type HistoryDirection } from './useFilesystemHistory';
import type { useFatfsManager, useLittlefsManager, useSpiffsManager } from './useFilesystemManagers';

type Issue = Exclude<FilesystemReadResult, { status: 'ok' }> | { status: 'tooLarge' };

type Manager = ReturnType<typeof useLittlefsManager | typeof useFatfsManager | typeof useSpiffsManager>;

function inspectionTarget(manager: Manager) {
  if ('spiffsState' in manager) {
    return {
      expectedFormat: 'spiffs', expected: 'SPIFFS', state: manager.spiffsState,
      // The legacy SPIFFS manager uses a flat list. Only the inspector infers directories.
      tree: reactive({ files: [] as LittlefsEntry[], currentPath: '/' }),
      stopping: manager.spiffsLoadCancelRequested, dialog: manager.spiffsLoadingDialog, saveDialog: manager.spiffsSaveDialog,
    } as const;
  }
  if ('littlefsState' in manager) {
    return {
      expectedFormat: 'littlefs', expected: 'LittleFS', state: manager.littlefsState, tree: manager.littlefsState,
      stopping: manager.littlefsLoadCancelRequested, dialog: manager.littlefsLoadingDialog, saveDialog: manager.littlefsSaveDialog,
    } as const;
  }
  return {
    expectedFormat: 'fatfs', expected: 'FATFS', state: manager.fatfsState, tree: manager.fatfsState,
    stopping: manager.fatfsLoadCancelRequested, dialog: manager.fatfsLoadingDialog, saveDialog: manager.fatfsSaveDialog,
  } as const;
}

interface FilesystemActions {
  confirmSwitch(format: 'spiffs' | 'littlefs' | 'fatfs', offset: number): Promise<boolean>;
  confirm(options: { title: string; message: string; confirmText: string; cancelText: string; destructive: boolean }): Promise<boolean>;
  canSave(): boolean;
  keepDrafts?(): boolean;
  draft?(offset: number): { bytes: Uint8Array; change?: ImageChange } | undefined;
  updateDraft?(offset: number, bytes?: Uint8Array, change?: ImageChange): void;
  maintenance: Ref<boolean>;
  download(name: string, bytes: Uint8Array): void;
  saved(message: string): void;
  failed(): Promise<void>;
}

// Each tab keeps the last successful snapshot of its selected partition.
export function useFilesystemInspection(
  manager: Manager,
  reader: Readonly<Ref<InspectionReader | null>>,
  blocked: Readonly<Ref<boolean>>,
  onConnectionFailure: (expected: string) => Promise<void>,
  actions: FilesystemActions,
) {
  const { t } = useI18n();
  const { expectedFormat, expected, state, tree, stopping, dialog, saveDialog } = inspectionTarget(manager);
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

  // Each format has its own manager. Keep only offsets and sizes for this connection.
  const backedUpPartitions = new Map<number, number>();

  // A draft belongs to exactly one device, partition and successful read.
  let editor: FilesystemEditor | undefined;
  let original: ReturnType<typeof filesystemSnapshot> | undefined;
  let staged: ReturnType<typeof filesystemSnapshot> | undefined;
  let imageChange: ImageChange | undefined;
  const pending = shallowRef<PendingChange[]>([]);
  const history = useFilesystemHistory();

  function acceptSnapshot() {
    history.clear();
    original = staged;
    imageChange = undefined;
    pending.value = [];
    state.dirty = false;
  }
  const editable = computed(() => !!details.value && !!editor);
  const title = (key: string) => t('filesystem.controls.' + key);
  const ask = (label: string, message: string) => actions.confirm({
    title: label, confirmText: t('dialogs.confirm'), cancelText: t('dialogs.cancel'), message, destructive: true,
  });
  const confirmDiscard = () => !state.dirty || ask(t('filesystem.unsavedChanges'), t('filesystem.edit.discard'));
  const absolute = (name: string) => (tree.currentPath === '/' ? '/' : tree.currentPath + '/') + name;
  const validName = (name: string) => !!name.trim() && name !== '.' && name !== '..' && !/[\\/]/.test(name);

  function applyView(view: FilesystemView) {
    staged = filesystemSnapshot(view);
    cached = view.cachedFiles;
    tree.files = view.entries;
    details.value = view.details;
    if (!tree.files.some(f => f.type === 'dir' && f.path === tree.currentPath)) tree.currentPath = '/';
  }

  type PrepareEdit = () => Promise<FilesystemEdit[] | Uint8Array | undefined>;
  async function stage(prepare: PrepareEdit | HistoryDirection, restore = false) {
    const draft = editor;
    if (!draft || blocked.value || state.busy || state.saving || !reader.value) return;
    state.busy = true;
    state.error = null;
    issue.value = null;
    try {
      const replay = typeof prepare === 'string' ? history.prepare(prepare, () => draft.download()) : undefined;
      const changes = typeof prepare === 'function' ? await prepare() : replay?.image;
      if (!changes?.length || editor !== draft) return;
      const previous = replay ? undefined : draft.download();
      const previousKind = imageChange;
      const result = await draft.stage(changes);
      if (editor !== draft) return;
      applyView(result);
      state.dirty = !!draft.changedSectors;
      // Returning to a clean draft must leave redo available. Only a new
      // snapshot or a verified save replaces the baseline and clears history.
      if (!state.dirty) imageChange = undefined;
      else if (replay) imageChange = replay.kind;
      else if (restore) imageChange = 'restore';
      else if (!(changes instanceof Uint8Array) && changes.some(edit => edit.kind === 'format')) imageChange = 'format';
      pending.value = state.dirty ? filesystemChanges(original!, staged!, imageChange) : [];
      const bytes = draft.download();
      if (replay) replay.accept();
      else if (previous) history.record(previous, bytes, previousKind, imageChange);
      if (actions.keepDrafts?.() && state.selectedId !== null) {
        actions.updateDraft?.(state.selectedId, state.dirty ? bytes : undefined, imageChange);
      }
      return true;
    } catch {
      if (editor === draft) state.error = t(restore ? 'filesystem.edit.incompatible' : 'filesystem.edit.invalid');
    } finally {
      state.busy = false;
    }
  }

  const edits = {
    getFile,
    getOriginal(path: string) {
      return original?.get(path) ?? undefined;
    },
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undoLast: () => stage('undo'),
    redoLast: () => stage('redo'),
    allEntries: () => tree.files,
    stageOperation(operation: VolumeOperation) {
      return stage(async () => {
        if (!cached || (operation.kind === 'newFile' && operation.folder !== tree.currentPath)) return;
        return planVolumeOperation(tree.files, cached, expectedFormat, operation);
      });
    },
    exportImage() {
      const offset = state.selectedId;
      if (!editor || offset === null || !state.dirty || blocked.value || state.busy || state.saving) return;
      try {
        actions.download(expected + '-' + offset.toString(16) + '-modified.bin', editor.download());
      } catch {
        state.error = t('filesystem.inspection.downloadFailed');
      }
    },
    archive(paths?: string[], parent = tree.currentPath) {
      if (!cached || blocked.value || state.busy || state.saving) return;
      try {
        const bytes = folderArchive(tree.files, cached, parent, paths);
        const folder = parent.split('/').at(-1)?.replace(/[^a-z0-9_-]+/gi, '_');
        actions.download(expected + (folder ? '-' + folder : '') + '.zip', bytes);
        state.error = null;
      } catch {
        state.error = t('editorUx.zipError');
      }
    },
    removeMany(paths: string[]) {
      return stage(async () => {
        const all = selectedEntries(tree.files, tree.currentPath, paths);
        const list = paths.slice(0, 8);
        if (paths.length > list.length) list.push(t('filesUx.more', { count: paths.length - list.length }));
        if (!await ask(t('editorUx.remove'), t('editorUx.confirmDelete', { count: all.length }) + '\n\n' + list.join('\n'))) return;
        // Empty directories last. SPIFFS folders disappear along with their files.
        return all.filter(entry => expectedFormat !== 'spiffs' || entry.type === 'file')
          .sort((a, b) => b.path.length - a.path.length)
          .map(({ path }) => ({ kind: 'delete' as const, path }));
      });
    },
    writeText(path: string, originalBytes: Uint8Array, bytes: Uint8Array) {
      return stage(async () => {
        if (originalBytes !== cached?.get(path) || bytes.length > maxTextSize) throw new Error('Invalid edit');
        return [{ kind: 'write', path, bytes }];
      });
    },
    undo(path: string | null) {
      return stage(async () => {
        if (!original || !staged || !state.dirty || !editor) return;
        if (path === null) {
          const current = editor;
          if (await confirmDiscard() && current === editor) return current.backup();
          return;
        }
        const change = pending.value.find(item => item.path === path);
        if (!change || change.path === null || change.blocked) return;
        // Restore the exact image on the final undo, including allocation metadata.
        return pending.value.length === 1 ? editor.backup() : undoFile(original, staged, path);
      });
    },
    created(offset: number, size: number) {
      // Creation required a backup of this exact partition in this session.
      backedUpPartitions.set(offset, size);
      if (!state.dirty && state.selectedId !== offset) {
        clear();
        state.selectedId = offset;
      }
    },
    backup() {
      const offset = state.selectedId;
      if (!editor || offset === null || blocked.value || state.busy) return;
      try {
        actions.download(expected + '-' + offset.toString(16) + '.bin', editor.backup());
        backedUpPartitions.set(offset, editor.size);
        state.backupDone = true;
        state.error = null;
      } catch {
        state.error = t('filesystem.inspection.downloadFailed');
      }
    },
    restore(file: File) {
      return stage(async () => {
        if (file.size !== editor!.size) throw new RangeError();
        if (await ask(title('restore'), t('filesystem.edit.restore'))) return new Uint8Array(await file.arrayBuffer());
      }, true);
    },
    upload(batch: LittlefsUploadPayload[], compare: (files: Replacement[]) => Promise<boolean>) {
      return stage(async () => {
        const planned: FilesystemEdit[] = [];
        const key = (path: string) => expectedFormat === 'fatfs' ? path.toUpperCase() : path;
        const existing = new Map(tree.files.map(entry => [key(entry.path), entry]));
        const names = new Set<string>();
        let size = 0;
        const overwrite: Replacement[] = [];
        for (const item of batch) {
          if (!item.path.split('/').every(validName)) throw new RangeError();
          const path = absolute(item.path);
          const match = existing.get(key(path));
          if (names.has(key(path))) throw new RangeError();
          names.add(key(path));
          if (item.isDir) {
            if (match?.type === 'file') throw new RangeError();
            if (expectedFormat !== 'spiffs' && !match) planned.push({ kind: 'mkdir', path });
          } else {
            if (!item.file || match?.type === 'dir') throw new RangeError();
            size += item.file.size;
            if (size > editor!.size) throw new RangeError();
            const bytes = new Uint8Array(await item.file.arrayBuffer());
            if (match) overwrite.push({ path: match.path, before: cached!.get(match.path)!, after: bytes });
            planned.push({ kind: 'write', path: match?.path ?? path, bytes });
          }
        }
        if (overwrite.length && !await compare(overwrite)) return;
        return planned;
      });
    },
    mkdir(name: string) {
      return stage(async () => {
        if (!validName(name) || expectedFormat === 'spiffs') throw new RangeError();
        return [{ kind: 'mkdir', path: absolute(name) }];
      });
    },
    rename(path: string, name: string) {
      return stage(async () => {
        if (!validName(name)) throw new RangeError();
        const parent = path.slice(0, path.lastIndexOf('/') + 1);
        return [{ kind: 'rename', path, newPath: parent + name }];
      });
    },
    remove(path: string) {
      return stage(async () => {
        if (await ask(t('filesystem.actions.delete', { file: path }), t('filesystem.edit.delete', { path }))) {
          return [{ kind: 'delete', path }];
        }
      });
    },
    format() {
      return stage(async () => {
        if (state.backupDone && await ask(title('format'), t('filesystem.edit.format', { name: expected }))) {
          return [{ kind: 'format' }];
        }
      });
    },
    async save(name: string, baud: number | null) {
      const draft = editor;
      const offset = state.selectedId;
      const device = reader.value;
      if (!actions.canSave() || !device || !draft || offset === null || !state.backupDone || !state.dirty || blocked.value || state.busy) return;
      const confirmedView = staged;
      const count = draft.changedSectors;
      const summary = pending.value.slice(0, 5).map(item => [t('filesUx.' + item.kind), item.path].join(' ').trim());
      if (pending.value.length > summary.length) summary.push(t('filesUx.more', { count: pending.value.length - summary.length }));
      const confirmed = await ask(title('save'), t('filesystem.edit.save', {
        name, count, offset: '0x' + offset.toString(16).toUpperCase(),
      }) + '\n\n' + summary.join('\n'));
      if (!confirmed || confirmedView !== staged || !actions.canSave() || draft !== editor ||
          device !== reader.value || blocked.value || state.busy) return;
      const connection = connectionLabel(baud);
      state.saving = actions.maintenance.value = saveDialog.visible = true;
      state.error = null;
      saveDialog.value = 0;
      saveDialog.label = t('filesystem.edit.check') + ' · ' + connection;
      try {
        const status = await draft.save((phase, done, total) => {
          if (draft !== editor) return;
          const check = phase === 'check';
          saveDialog.value = (check ? 0 : 50) + Math.floor(50 * done / total);
          saveDialog.label = (check ? t('filesystem.edit.check') : t('flashFirmware.programming.progress', {
            done: done.toLocaleString(), total: total.toLocaleString(),
          })) + ' · ' + connection;
        });
        if (draft !== editor) return;
        if (status === 'changed') {
          state.error = t('filesystem.edit.changed');
          return;
        }
        acceptSnapshot();
        actions.saved(t('flashFirmware.programming.verified', { size: (count * sectorSize).toLocaleString() }) + ' · ' + connection);
      } catch {
        if (editor === draft) await actions.failed();
      } finally {
        actions.maintenance.value = state.saving = saveDialog.visible = false;
      }
    },
  };

  function clear() {
    // Disconnect drops the reader before clearing each tab. A refresh keeps the session.
    if (!reader.value) backedUpPartitions.clear();
    editor = undefined;
    staged = undefined;
    acceptSnapshot();
    state.lastReadAt = null;
    state.backupDone = false;
    details.value = null;
    state.error = null;
    issue.value = null;
    cached = undefined;
    tree.files = [];
    tree.currentPath = '/';
    state.loadCancelled = false;
  }

  async function select(offset: number | null) {
    if (offset === null || offset === state.selectedId || blocked.value || state.busy) return;
    const device = reader.value;
    const draft = staged;
    if (state.dirty && !actions.keepDrafts?.() && !await actions.confirmSwitch(expectedFormat, offset)) return;
    if (device !== reader.value || draft !== staged || blocked.value || state.busy) return;
    clear();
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
    dialog.label = t('filesystem.inspection.stopping', { fs: expected });
    active.abort();
  }

  // A cache miss must never trigger another device session.
  function getFile(path: string, preview = false) {
    if (!reader.value || active || blocked.value) return;
    const bytes = cached?.get(path);
    if (!bytes) return;
    state.error = null;
    issue.value = null;
    if (preview && bytes.length > SPIFFS_VIEWER_MAX_BYTES) {
      issue.value = { status: 'tooLarge' };
      return;
    }
    return bytes;
  }

  function ensureLoaded(baud: number | null, partitionLabel?: string) {
    // An empty volume is cached too. Only an explicit refresh or a new
    // selection may retry a failed or cancelled read.
    if (cached || issue.value || state.loadCancelled) return;
    return read(baud, partitionLabel);
  }

  async function read(baud: number | null, partitionLabel?: string) {
    const device = reader.value;
    const offset = state.selectedId;
    if (!device || offset === null || active || blocked.value || !device.canReadFilesystem(offset, expectedFormat)) return;
    if (state.dirty && !await confirmDiscard()) return;
    if (reader.value !== device || offset !== state.selectedId || blocked.value || state.busy) return;
    if (state.dirty && actions.keepDrafts?.()) actions.updateDraft?.(offset);
    clear();
    const controller = new AbortController();
    const { signal } = controller;
    active = controller;
    const current = () => device === reader.value && offset === state.selectedId;
    state.loading = true;
    dialog.visible = true;
    dialog.value = 0;
    const name = partitionLabel || expected;
    const target = baud === null ? { target: name } : { name, baud: baud.toLocaleString() };
    dialog.label = t(baud === null ? 'dialogs.usbReading' : 'filesystem.inspection.reading', target);
    try {
      const result = await device.readFilesystem({
        expectedFormat,
        offset, signal,
        onProgress(bytesRead, totalBytes) {
          if (!current() || signal.aborted) return;
          dialog.label = t(baud === null ? 'dialogs.usbReadProgress' : 'filesystem.inspection.progress', {
            ...target, read: bytesRead.toLocaleString(), total: totalBytes.toLocaleString(),
          });
          dialog.value = totalBytes ? Math.min(100, Math.floor((bytesRead / totalBytes) * 100)) : 0;
        },
      });
      if (!current()) return;
      signal.throwIfAborted();
      if (result.status !== 'ok') {
        clear();
        issue.value = result;
        return;
      }

      // Publish both the snapshot and its staged replacement only after replay finishes.
      const saved = actions.draft?.(offset);
      const view = saved && result.editor ? await result.editor.stage(saved.bytes) : undefined;
      if (!current()) return;
      signal.throwIfAborted();
      editor = result.editor;
      state.backupDone = !!editor && backedUpPartitions.get(offset) === editor.size;
      applyView(result);
      acceptSnapshot();
      // A different volume of the same format may have been visited. Replay
      // its draft against the pristine volume so per-file undo still works.
      if (saved && editor && view) {
        applyView(view);
        imageChange = saved.change;
        state.dirty = true;
        pending.value = filesystemChanges(original!, staged!, imageChange);
        history.record(editor.backup(), saved.bytes, undefined, imageChange);
      }
      state.lastReadAt = Date.now();
    } catch (cause) {
      if (!current()) return;
      if (signal.aborted && cause === signal.reason) {
        state.loadCancelled = true;
        return;
      }
      if (actions.keepDrafts?.()) {
        clear();
        issue.value = { status: 'corrupt' };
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

  return { edits, editable, pending, read, ensureLoaded, getFile, select, navigate, navigateUp, tree, clear, cancel, error, details, usage };
}
