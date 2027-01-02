<template>
  <v-dialog v-if="targets.length" v-model="open" max-width="960" scrollable>
    <template #activator="{ props: trigger }">
      <v-btn v-bind="trigger" variant="text" size="small" prepend-icon="mdi-folder-swap-outline"
        :disabled="disabled" data-testid="transfer-open">{{ t('transferUx.title') }}</v-btn>
    </template>
    <v-card v-if="open" class="transfer" :title="t('transferUx.title')">
      <v-card-text>
        <p v-if="!preview" class="mb-3">{{ t('transferUx.hint') }}</p>
        <v-progress-linear v-if="busy" indeterminate color="primary" />
        <v-alert v-if="issue" variant="tonal" type="warning" class="my-2" role="alert">{{ t(issue) }}</v-alert>
        <div v-show="!preview" class="volumes">
          <section>
            <h3 class="text-subtitle-1 font-weight-bold">{{ t('transferUx.from') }}</h3>
            <v-file-input variant="outlined" density="compact" hide-details :label="t('transferUx.file')"
              :disabled="busy" data-testid="transfer-source" @update:model-value="pick" />
            <v-select v-if="sources.length" class="mt-2" variant="outlined" density="compact" hide-details
              :label="t('nvsInspector.partitionSelectLabel')" :disabled="busy" :items="choices(sources)"
              :model-value="from" data-testid="transfer-from" @update:model-value="chooseSource" />
            <template v-if="source && dest">
              <v-text-field v-model="filter" class="mt-3" variant="outlined" density="compact" clearable
                :label="t('filesystem.filter.search')" prepend-inner-icon="mdi-magnify" hide-details />
              <p v-if="!shown.length" class="pa-3">{{ t(rows.length ? 'filesystem.noMatches' : 'filesystem.filterCount.noFiles') }}</p>
              <v-virtual-scroll v-else max-height="270" :items="shown" data-testid="transfer-files">
                <template #default="{ item }">
                  <v-checkbox v-model="selection" multiple hide-details density="compact" color="primary"
                    :value="item.path" :disabled="busy || item.action === 'blocked' || item.action === 'same'">
                    <template #label>
                      <span class="path">
                        <bdi>{{ item.path }}</bdi>
                        <span class="d-block text-caption" :class="{ 'text-warning': item.action === 'replace' }">
                          {{ t(actions[item.action]) }} · {{ size(item.size) }}
                        </span>
                      </span>
                    </template>
                  </v-checkbox>
                </template>
              </v-virtual-scroll>
            </template>
          </section>
          <section>
            <h3 class="text-subtitle-1 font-weight-bold">{{ t('transferUx.to') }}</h3>
            <v-text-field variant="outlined" density="compact" hide-details readonly
              :label="t('transferUx.file')" :model-value="image.name" />
            <v-select class="mt-2" variant="outlined" density="compact" hide-details
              :label="t('nvsInspector.partitionSelectLabel')" :disabled="busy" :items="choices(targets)"
              :model-value="to" data-testid="transfer-to" @update:model-value="chooseTarget" />
            <template v-if="usage">
              <div class="my-3">
                {{ t('filesystem.usage.used', { used: size(usage.used), capacity: size(usage.capacity),
                  percent: Math.round(usage.used * 100 / usage.capacity) }) }}
                <v-progress-linear rounded color="primary" class="mt-1" :model-value="100 * usage.used / usage.capacity" />
              </div>
              <p v-if="!existing.length">{{ t('filesystem.filterCount.noFiles') }}</p>
              <v-virtual-scroll v-else max-height="270" :items="existing">
                <template #default="{ item }">
                  <div class="file">
                    <bdi class="path">{{ item.path }}</bdi>
                    <small :class="{ 'text-warning': replaced.has(item.path) }">
                      <template v-if="replaced.has(item.path)">{{ t('transferUx.replace') }} · </template>{{ size(item.size) }}
                    </small>
                  </div>
                </template>
              </v-virtual-scroll>
            </template>
          </section>
        </div>
        <div v-if="preview" data-testid="transfer-preview">
          <p class="mb-3">
            <bdi>{{ incoming?.name }}</bdi> · {{ hex(from!) }}
            <v-icon size="small" class="mx-1" icon="mdi-arrow-right" />
            <bdi>{{ preview.name }}</bdi> · {{ hex(to!) }}
          </p>
          <v-alert type="success" variant="tonal" density="compact" role="status">
            {{ t('rebuildUx.verified') }} · {{ t('transferUx.used') }}
            {{ size(preview.before.used) }} → {{ size(preview.after.used) }}
          </v-alert>
          <h3 class="text-subtitle-1 font-weight-bold mt-2">{{ t('filesUx.review', { count: preview.rows.length }) }}</h3>
          <v-virtual-scroll max-height="320" :items="preview.rows">
            <template #default="{ item }">
              <div class="file">
                <span class="path">
                  <strong :class="{ 'text-warning': item.action === 'replace' }">{{ t(actions[item.action]) }}</strong> ·
                  <bdi v-if="item.path !== item.target">{{ item.path }} → </bdi><bdi>{{ item.target }}</bdi>
                </span>
                <small><template v-if="item.previous != null">{{ size(item.previous) }} → </template>{{ size(item.size) }}</small>
              </div>
            </template>
          </v-virtual-scroll>
        </div>
      </v-card-text>
      <v-card-actions class="footer flex-wrap">
        <div v-if="selection.length" role="status" class="text-body-2">
          {{ t('editorUx.selected', { count: selection.length }) }} · {{ size(selectedBytes) }} ·
          {{ t('editorUx.overwrites', { count: replaced.size }) }}
          <div v-if="tooLarge" class="text-error">{{ t('transferUx.tooLarge') }}</div>
        </div>
        <v-spacer />
        <v-btn data-testid="transfer-close" @click="open = false">{{ t('filesystem.preview.close') }}</v-btn>
        <v-btn v-if="preview" variant="text" prepend-icon="mdi-arrow-left" data-testid="transfer-back"
          @click="preview = undefined">{{ t('transferUx.selection') }}</v-btn>
        <v-btn v-if="preview" variant="flat" color="primary" prepend-icon="mdi-download" data-testid="transfer-export"
          @click="emit('download', preview.name, preview.bytes)">{{ t('transferUx.export') }}</v-btn>
        <v-btn v-else variant="tonal" color="primary" :disabled="busy || !selection.length || tooLarge"
          data-testid="transfer-review" @click="review">{{ t('transferUx.verify') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FilesystemView, LocalImage } from '../services/deviceBackend';
import { formatBytes } from '../utils/formatBytes';
import { hex } from '../utils/firmware';
import { transferVolumes, readTransferVolume, transferUsage, transferRows, previewTransfer, exceedsCapacity,
  type TransferVolume } from '../utils/imageTransfer';

const props = defineProps<{
  image: LocalImage;
  openImage: (file: File) => Promise<LocalImage>;
  disabled?: boolean;
}>();
const emit = defineEmits<{ download: [name: string, bytes: Uint8Array] }>();
const { t } = useI18n();
const actions = { replace: 'transferUx.replace', add: 'filesUx.add', same: 'editorUx.identical', blocked: 'transferUx.blocked' };
const names = { littlefs: 'LittleFS', spiffs: 'SPIFFS', fatfs: 'FATFS' };
const size = (n: number) => formatBytes(n) || t('filesystem.inspection.bytes', { count: 0 });
const choices = (volumes: TransferVolume[]) => volumes.map(v => ({
  title: [v.label, names[v.format], hex(v.offset), size(v.size)].filter((s, i, arr) => s && arr.indexOf(s) === i).join(' · '),
  value: v.offset,
}));
const open = ref(false);
const busy = ref(false);
const issue = ref('');
const from = ref<number>();
const to = ref<number>();
const incoming = shallowRef<LocalImage>();
const source = shallowRef<FilesystemView>();
const dest = shallowRef<FilesystemView>();
const filter = ref('');
const selection = ref<string[]>([]);
const preview = shallowRef<Awaited<ReturnType<typeof previewTransfer>>>();
const sources = computed(() => incoming.value ? transferVolumes(incoming.value) : []);
const targets = computed(() => transferVolumes(props.image, true));
const usage = computed(() => dest.value && transferUsage(dest.value));
const rows = computed(() => source.value && dest.value ? transferRows(source.value, dest.value) : []);
const shown = computed(() => {
  const query = filter.value?.toLowerCase();
  return query ? rows.value.filter(row => row.path.toLowerCase().includes(query)) : rows.value;
});
const existing = computed(() => dest.value?.entries.filter(e => e.type === 'file') ?? []);
const selected = computed(() => {
  const paths = new Set(selection.value);
  return rows.value.filter(row => paths.has(row.path));
});
const selectedBytes = computed(() => selected.value.reduce((sum, row) => sum + row.size, 0));
const tooLarge = computed(() => !!dest.value && selected.value.length > 0 && exceedsCapacity(dest.value, selected.value));
const replaced = computed(() => new Set(selected.value.filter(row => row.action === 'replace').map(row => row.target)));

let controller: AbortController | undefined;
async function run(action: (signal: AbortSignal) => Promise<void>, error = 'transferUx.invalid') {
  if (busy.value) return;
  busy.value = true;
  issue.value = '';
  controller = new AbortController();
  const { signal } = controller;
  try { await action(signal); }
  catch { if (!signal.aborted) issue.value = error; }
  finally { if (!signal.aborted) busy.value = false; }
}

function release(image?: LocalImage) {
  if (image && 'reader' in image && image !== props.image) void image.reader.close();
}

function resetSelection() {
  filter.value = '';
  selection.value = [];
  preview.value = undefined;
}

function clear() {
  controller?.abort();
  busy.value = false;
  release(incoming.value);
  incoming.value = source.value = dest.value = undefined;
  from.value = to.value = undefined;
  resetSelection();
}

function pick(input: File | File[] | null) {
  const file = Array.isArray(input) ? input[0] : input;
  release(incoming.value);
  incoming.value = source.value = from.value = undefined;
  resetSelection();
  void run(async signal => {
    if (!file) return;
    const image = await props.openImage(file);
    if (signal.aborted) return release(image);
    incoming.value = image;
    if (!sources.value.length) throw Error('Missing source');
    await loadSource(sources.value[0].offset, signal);
  });
}

async function loadSource(offset: number, signal: AbortSignal) {
  from.value = offset;
  source.value = undefined;
  resetSelection();
  source.value = await readTransferVolume(incoming.value!, offset, signal);
}

function chooseSource(offset: number) {
  void run(signal => loadSource(offset, signal));
}

function chooseTarget(offset: number) {
  void run(async signal => {
    to.value = offset;
    dest.value = undefined;
    resetSelection();
    dest.value = await readTransferVolume(props.image, offset, signal, true);
  });
}

function review() {
  if (to.value == null || !source.value || !selection.value.length) return;
  void run(async signal => {
    const copy = await previewTransfer(props.image, to.value!, source.value!, [...selection.value], props.openImage, signal);
    if (!signal.aborted) preview.value = copy;
  }, 'transferUx.failed');
}

watch(open, active => active ? chooseTarget(targets.value[0].offset) : clear());
watch(() => [props.image, props.disabled], () => { open.value = false; });
watch(selection, () => {
  preview.value = undefined;
  if (issue.value === 'transferUx.failed') issue.value = '';
}, { deep: true });
onUnmounted(clear);
</script>

<style scoped>
.transfer { overflow-wrap: anywhere; }
.transfer :deep(.v-card-title), .footer :deep(.v-btn__content) { white-space: normal; }
.volumes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.volumes section { border: 1px solid rgba(var(--v-theme-on-surface), .16); border-radius: 10px; padding: 14px; }
.file { display: flex; gap: 10px; align-items: center; justify-content: space-between; padding-block: 9px; border-top: 1px solid rgba(var(--v-theme-on-surface), .12); }
.file small { flex-shrink: 0; }
.path { overflow-wrap: anywhere; min-width: 0; white-space: normal; }
.volumes :deep(.v-label) { opacity: 1; }
.footer .v-btn { margin-inline-start: 0; min-height: 42px; height: auto; }
@media (max-width: 700px) {
  .transfer :deep(.v-card-text) { padding: 12px; }
  .footer .v-btn { min-width: 0; max-width: 100%; }
  .volumes { grid-template-columns: minmax(0, 1fr); }
  .volumes section { padding: 10px; }
  .footer > div:first-child { flex-basis: 100%; }
}
</style>
