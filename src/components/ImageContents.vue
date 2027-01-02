<template>
  <section :class="compact ? 'compact' : 'contents border rounded-lg mt-3 pa-4'" data-testid="image-contents">
    <div v-if="!compact" class="description">
      <h3 class="text-subtitle-1 font-weight-bold">
        <v-icon icon="mdi-folder-search-outline" color="primary" class="me-2" />{{ t('contentsUx.title') }}
      </h3>
      <p class="text-body-2 text-medium-emphasis">{{ t('contentsUx.hint') }}</p>
    </div>
    <v-dialog v-model="opened" scrollable max-width="1040">
      <template #activator="{ props: trigger }">
        <v-btn v-bind="trigger" :variant="compact ? 'text' : 'tonal'" :size="compact ? 'small' : 'default'"
          color="primary" prepend-icon="mdi-magnify-scan" data-testid="contents-scan">
          {{ t(result ? 'contentsUx.title' : 'contentsUx.scan') }}{{ result ? ' · ' + result.items.length : '' }}
        </v-btn>
      </template>
      <v-card v-if="opened" rounded="lg" data-testid="contents-dialog">
        <v-card-title class="d-flex align-center ga-2">
          <v-icon icon="mdi-folder-search-outline" color="primary" />
          {{ t('contentsUx.title') }}
          <v-spacer />
          <v-btn size="small" icon="mdi-close" variant="text" :aria-label="t('filesystem.preview.close')" @click="opened = false" />
        </v-card-title>
        <v-divider />
        <v-card-text>
          <div class="text-body-2 text-medium-emphasis mb-3">{{ t('contentsUx.hint') }}</div>
          <v-alert v-if="failed" type="error" variant="tonal">{{ t('recoveryScanUx.failed') }}</v-alert>
          <v-progress-linear v-else-if="!result" :model-value="progress" height="6" color="primary"
            :aria-label="t('contentsUx.scan')" rounded />
          <template v-else>
            <v-alert v-if="result.limited" type="warning" density="compact" variant="tonal" class="mb-3">
              {{ t('recoveryScanUx.limited') }}
            </v-alert>
            <p v-if="!result.items.length" data-testid="contents-none">{{ t('contentsUx.none') }}</p>
            <template v-else>
              <details class="confidence-help mb-3 text-body-2">
                <summary>{{ t('contentsUx.guide') }}</summary>
                <p v-for="(_, status) in ratings" :key="status">
                  <strong>{{ t('contentsUx.' + status) }}</strong> · {{ t('contentsUx.' + status + 'Hint') }}
                </p>
              </details>
              <v-alert v-if="result.items.some(i => i.kind === 'fat32')" density="compact" type="info" variant="tonal" class="mb-3">
                {{ t('contentsUx.fat32') }}
              </v-alert>
              <v-text-field v-if="result.items.length > 6" v-model="filter" :label="t('contentsUx.filter')" clearable
                :placeholder="t('contentsUx.filter')" density="compact" hide-details variant="outlined"
                prepend-inner-icon="mdi-magnify" class="mb-3" />
              <p v-if="!filtered.length">{{ t('filesystem.noMatches') }}</p>
              <section v-for="group in groups" :key="group.key" class="mb-3">
                <h4 class="text-subtitle-2 font-weight-bold mb-1">{{ t(group.key) }} · {{ group.rows.length }}</h4>
                <div v-for="row in group.rows" :key="row.key" class="result border-t" data-testid="content-row">
                  <div class="identity">
                    <v-icon :icon="row.icon" color="primary" size="22" />
                    <div>
                      <b class="text-body-2 font-weight-bold">{{ row.title }}</b>
                      <div class="text-caption text-medium-emphasis"><bdi>{{ row.location }}</bdi></div>
                    </div>
                  </div>
                  <v-tooltip :text="t('contentsUx.' + row.item.confidence + 'Hint')" location="top">
                    <template #activator="{ props: tip }">
                      <v-chip v-bind="tip" tabindex="0" size="small" variant="tonal" class="rating"
                        :color="ratings[row.item.confidence].color" :prepend-icon="ratings[row.item.confidence].icon"
                        data-testid="content-confidence">{{ t('contentsUx.' + row.item.confidence) }}</v-chip>
                    </template>
                  </v-tooltip>
                  <v-btn v-if="image" size="small" variant="text" color="primary" :title="t('hexUx.title')"
                    data-testid="content-offset" @click="jump(row.item.offset)"><code>{{ hex(row.item.offset) }}</code></v-btn>
                  <code v-else>{{ hex(row.item.offset) }}</code>
                  <span class="text-body-2 size">{{ row.item.length ? row.item.length.toLocaleString(locale) + ' B' : '—' }}</span>
                  <div class="actions">
                    <v-btn v-if="row.preview" size="small" color="primary" variant="tonal" data-testid="content-preview"
                      @click="selected = row.item">{{ t(row.preview) }}</v-btn>
                    <v-btn v-if="row.extract" size="small" icon="mdi-download-outline" variant="text"
                      :title="t('filesystem.preview.download')" data-testid="content-extract"
                      :aria-label="t('boardUx.download', { name: contentName(row.item) })" @click="extract(row.item)" />
                  </div>
                </div>
              </section>
            </template>
          </template>
        </v-card-text>
        <v-divider />
        <v-card-actions>
          <span v-if="result?.items.length" class="text-caption text-medium-emphasis ps-2">{{ t('contentsUx.private') }}</span>
          <v-spacer />
          <v-btn @click="opened = false">{{ t(result || failed ? 'filesystem.preview.close' : 'dialogs.cancel') }}</v-btn>
        </v-card-actions>
        <ImageContentPreview v-if="source" :item="selected" :bytes="source" :open-image="openImage"
          @close="selected = undefined" @download="(name, bytes) => emit('download', name, bytes)" />
      </v-card>
    </v-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import { scanContents, type ContentItem, type ScanResult } from '../utils/imageContents';
import { contentBytes, contentLocation, contentName, contentTitle, hasBytes, isVolume } from '../utils/imageContentView';
import { hex } from '../utils/firmware';
import ImageContentPreview from './ImageContentPreview.vue';

const props = defineProps<{
  image?: LocalImage;
  file?: File;
  compact?: boolean;
  openImage: (file: File) => Promise<LocalImage>;
}>();
const emit = defineEmits<{ hex: [offset: number]; download: [name: string, bytes: Uint8Array] }>();
const { t, locale } = useI18n();
const source = shallowRef<Uint8Array>();
const selected = shallowRef<ContentItem>();
const result = shallowRef<ScanResult>();
const progress = ref(0);
const failed = ref(false);
const opened = ref(false);
const filter = ref('');

const ratings = {
  verified: { color: 'success', icon: 'mdi-check-circle-outline' },
  probable: { color: 'info', icon: 'mdi-progress-check' },
  possible: { color: 'warning', icon: 'mdi-help-circle-outline' },
};

function canExtract(item: ContentItem) {
  return hasBytes(item, source.value?.length ?? 0) && (!isVolume(item) || item.confidence === 'verified');
}

const filtered = computed(() => {
  const query = filter.value?.trim().toLowerCase();
  return (result.value?.items ?? []).map(item => {
    const volume = isVolume(item);
    const extract = canExtract(item);
    const preview = extract ? (item.kind === 'nvs' ? 'boardUx.nvs' : volume ? 'boardUx.open' : 'previewUx.preview') : '';
    const icon = volume ? 'mdi-database-outline' : ['png', 'jpeg', 'gif', 'svg'].includes(item.kind)
      ? 'mdi-image-outline' : ['gzip', 'zip'].includes(item.kind) ? 'mdi-folder-zip-outline' : 'mdi-file-code-outline';
    return { item, key: item.kind + '-' + item.offset, title: contentTitle(item), icon,
      location: contentLocation(props.image, item), extract, preview, volume };
  }).filter(row => !query || [row.title, row.location, hex(row.item.offset), t('contentsUx.' + row.item.confidence)].join(' ').toLowerCase().includes(query));
});
const groups = computed(() => [
  { key: 'contentsUx.volumes', rows: filtered.value.filter(r => r.volume) },
  { key: 'contentsUx.resources', rows: filtered.value.filter(r => !r.volume) },
].filter(g => g.rows.length));

function jump(offset: number) {
  opened.value = false;
  emit('hex', offset);
}

function extract(item: ContentItem) {
  if (!source.value || !result.value?.items.includes(item) || !canExtract(item)) return;
  emit('download', contentName(item), contentBytes(item, source.value));
}

watch([() => props.image, () => props.file], () => {
  opened.value = false;
  source.value = undefined;
  result.value = undefined;
});
watch(opened, async (active, _, cleanup) => {
  selected.value = undefined;
  filter.value = '';
  failed.value = false;
  if (!active) {
    if (props.file) { source.value = undefined; result.value = undefined; }
    return;
  }
  if (result.value) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  const { signal } = controller;
  progress.value = 0;
  try {
    const bytes = props.image?.bytes ?? (props.file && new Uint8Array(await props.file.arrayBuffer()));
    signal.throwIfAborted();
    if (!bytes) throw Error('Missing image');
    source.value = bytes;
    const scan = await scanContents(bytes, signal, fraction => { progress.value = 100 * fraction; });
    if (!signal.aborted) result.value = scan;
  } catch {
    if (!signal.aborted) failed.value = true;
  }
});
</script>

<style scoped>
.contents, .identity, .actions { display: flex; align-items: center; gap: 10px; }
.contents { justify-content: space-between; flex-wrap: wrap; }
.description { flex: 1 1 300px; }
.description :is(h3, p) { margin-block: 0; }
.compact { display: inline-flex; max-width: 100%; }
.result { display: grid; align-items: center; grid-template-columns: minmax(140px,1fr) 130px 110px 105px 172px; gap: 12px; padding-block: 10px; }
.identity { min-width: 0; overflow-wrap: anywhere; }
.size { font-variant-numeric: tabular-nums; text-align: right; }
.actions { justify-content: flex-end; gap: 4px; flex-wrap: wrap; }
.actions :deep(.v-btn__content) { white-space: normal; }
.actions :deep(.v-btn) { height: auto; min-height: 32px; max-width: 100%; }
.confidence-help summary { color: rgb(var(--v-theme-primary)); cursor: pointer; }
.confidence-help p { margin-block: 6px; }
.rating { justify-self: start; }
@media (max-width: 860px) {
  .result { grid-template-columns: minmax(0,1fr) auto; gap: 6px; }
  .identity { grid-column: 1 / -1; }
  .rating { max-width: 100%; }
  .result > .size { grid-column: 1; text-align: left; }
  .result > .actions { grid-column: 2; }
  .result > :is(code, .v-btn) { justify-self: end; }
}
</style>
