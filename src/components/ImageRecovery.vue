<template>
  <v-dialog v-model="dialog" max-width="820" scrollable>
    <template #activator="{ props: trigger }">
      <v-btn v-bind="trigger" variant="tonal" color="primary" class="scan-trigger mt-2" prepend-icon="mdi-file-search-outline"
        data-testid="recovery-scan" :disabled="!file && !bytes">
        {{ t('recoveryScanUx.scan') }}
      </v-btn>
    </template>
    <v-card rounded="lg" data-testid="image-recovery">
      <v-card-title class="text-wrap">{{ t('recoveryScanUx.scan') }}</v-card-title>
      <v-card-text>
        <p class="text-body-2 mb-3">{{ t('recoveryScanUx.hint') }}</p>
        <v-progress-linear v-if="running" :aria-label="t('recoveryScanUx.scan')" color="primary"
          :indeterminate="progress === 0" :model-value="progress" rounded />
        <v-alert v-else-if="failed" type="error" variant="tonal">{{ t('recoveryScanUx.failed') }}</v-alert>
        <template v-else-if="scan">
          <v-alert v-if="scan.limited" type="warning" density="compact" variant="tonal" class="mb-3">
            {{ t('recoveryScanUx.limited') }}
          </v-alert>
          <div role="status" class="text-subtitle-2">
            {{ scan.regions.length ? t('recoveryScanUx.found', { verified, total: scan.regions.length }) : t('recoveryScanUx.none') }}
          </div>
          <template v-if="scan.regions.length && source">
            <div class="overview py-3" aria-hidden="true">
              <div class="bar">
                <span v-for="(row, i) in scan.regions" :key="i" :class="{ possible: !row.verified, active: active === i }"
                  :style="{ left: 100 * row.offset / source.length + '%', width: 100 * row.length / source.length + '%' }" />
              </div>
              <div class="d-flex justify-space-between text-caption mt-1"><code>{{ hex(0) }}</code><code>{{ hex(source.length - 1) }}</code></div>
            </div>
            <p v-if="verified" class="text-body-2 text-medium-emphasis mb-3">
              <v-icon icon="mdi-shield-lock-outline" size="small" /> {{ t('exportUx.private') }}
            </p>
            <ul class="results" @mouseleave="active = -1" @focusout="active = -1">
              <li v-for="(row, i) in scan.regions" :key="i" class="region border-t" data-testid="recovery-region"
                @mouseenter="active = i" @focusin="active = i">
                <div class="flex-grow-1">
                  <strong>{{ title(row.kind) }}</strong>
                  <span v-if="row.target"> · {{ row.target }}</span>
                  <div><code>{{ hex(row.offset) }} – {{ hex(row.offset + row.length - 1) }}</code> · {{ formatBytes(row.length) }}</div>
                  <div class="text-body-2 mt-1" :class="row.verified ? 'text-success' : 'text-warning'">
                    <v-icon :icon="row.verified ? 'mdi-check-circle-outline' : 'mdi-help-circle-outline'" size="small" />
                    {{ evidence(row) }}
                  </div>
                </div>
                <v-btn v-if="row.verified" variant="tonal" color="primary" size="small" prepend-icon="mdi-download"
                  :data-testid="'recovery-download-' + row.offset" :aria-label="t('boardUx.download', { name: filename(row) })"
                  @click="download(row)">{{ t('hexUx.extract') }}</v-btn>
              </li>
            </ul>
          </template>
        </template>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn @click="dialog = false">{{ t(running ? 'dialogs.cancel' : 'filesystem.preview.close') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import { hex } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';
import { scanRecovery, type RecoveryRegion, type RecoveryScan } from '../utils/imageRecovery';

const props = defineProps<{
  file?: File;
  bytes?: Uint8Array;
  openImage: (file: File) => Promise<LocalImage>;
}>();
const emit = defineEmits<{ download: [name: string, bytes: Uint8Array] }>();
const { t } = useI18n();
const dialog = ref(false);
const source = shallowRef<Uint8Array>();
const scan = shallowRef<RecoveryScan>();
const running = ref(false);
const progress = ref(0);
const active = ref(-1);
const failed = ref(false);
const verified = computed(() => scan.value?.regions.filter(row => row.verified).length ?? 0);

function title(kind: RecoveryRegion['kind']) {
  if (kind === 'table') return t('recoveryScanUx.table');
  if (kind === 'application' || kind === 'bootloader' || kind === 'generic') return t('binaryUx.' + kind);
  return { spiffs: 'SPIFFS', fatfs: 'FATFS', nvs: 'NVS', littlefs: 'LittleFS' }[kind];
}

function evidence(row: RecoveryRegion) {
  if (!row.verified) return t('recoveryScanUx.possible');
  if (row.kind === 'table') return t('recoveryScanUx.layout');
  if (row.kind === 'nvs') return t('recoveryScanUx.pages');
  if (row.kind === 'spiffs' || row.kind === 'fatfs' || row.kind === 'littlefs') return t('recoveryScanUx.tree');
  return t('binaryUx.match') + ' · ' + t('binaryUx.checksum') + (row.digest ? ' + SHA-256' : '');
}

function filename(row: RecoveryRegion) {
  return 'recovered-' + row.kind + '-' + hex(row.offset) + '.bin';
}

function download(row: RecoveryRegion) {
  if (!source.value || !row.verified || !scan.value?.regions.includes(row)) return;
  emit('download', filename(row), source.value.slice(row.offset, row.offset + row.length));
}

watch([() => props.bytes, () => props.file], () => { dialog.value = false; });
watch(dialog, async (open, _, cleanup) => {
  running.value = open;
  failed.value = false;
  source.value = undefined;
  scan.value = undefined;
  active.value = -1;
  progress.value = 0;
  if (!open) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  const { signal } = controller;
  try {
    if (!props.bytes && (!props.file || props.file.size > 64 * 1024 * 1024)) throw RangeError('Image unavailable');
    const bytes = props.bytes ?? new Uint8Array(await props.file!.arrayBuffer());
    signal.throwIfAborted();
    const result = await scanRecovery(bytes, props.openImage, signal, value => { progress.value = value; });
    if (signal.aborted) return;
    source.value = bytes;
    scan.value = result;
  } catch {
    if (!signal.aborted) failed.value = true;
  } finally {
    if (!signal.aborted) running.value = false;
  }
});
</script>

<style scoped>
.scan-trigger { max-width: 100%; height: auto; min-height: 36px; }
.scan-trigger :deep(.v-btn__content) { white-space: normal; overflow-wrap: anywhere; padding-block: 6px; }
.overview { position: sticky; top: 0; background: rgb(var(--v-theme-surface)); z-index: 1; }
.bar { height: 22px; background: rgba(var(--v-theme-on-surface), .1); position: relative; overflow: hidden; border-radius: 5px; }
.bar span { position: absolute; height: 100%; min-width: 2px; background: rgb(var(--v-theme-success)); border-right: 1px solid rgb(var(--v-theme-surface)); }
.bar .possible { background: repeating-linear-gradient(45deg, rgb(var(--v-theme-warning)) 0 3px, transparent 3px 5px); }
.bar .active { outline: 2px solid rgb(var(--v-theme-on-surface)); outline-offset: -1px; z-index: 1; }
.results { padding: 0; list-style: none; }
.region { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding-block: 14px; overflow-wrap: anywhere; }
</style>
