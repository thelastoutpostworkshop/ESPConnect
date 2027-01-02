<template>
  <v-dialog :model-value="!!item" max-width="880" scrollable @update:model-value="!$event && emit('close')">
    <v-card v-if="item" data-testid="contents-preview" rounded="lg">
      <v-card-title class="d-flex ga-2 align-center">
        <v-btn v-if="selected" icon="mdi-arrow-left" size="small" variant="text"
          :aria-label="t('contentsUx.back')" @click="selected = undefined" />
        <span class="text-truncate"><bdi>{{ selected?.name ?? contentTitle(item) }}</bdi></span>
        <v-spacer />
        <code class="text-body-2">{{ hex(item.offset) }}</code>
      </v-card-title>
      <v-divider />
      <v-card-text>
        <v-alert v-if="failed" type="warning" variant="tonal">{{ t('previewUx.unavailable') }}</v-alert>
        <v-progress-linear v-else-if="!view" indeterminate />
        <div v-else-if="view.type === 'list'">
          <p v-if="item.kind === 'nvs'" class="mb-3">{{ t('contentsUx.keys') }}</p>
          <p v-if="!view.entries.length">{{ t('contentsUx.empty') }}</p>
          <v-text-field v-if="view.entries.length > 8" v-model="query" density="compact" variant="outlined"
            hide-details class="mb-3" :label="t('filesystem.filter.search')" prepend-inner-icon="mdi-magnify" />
          <v-virtual-scroll :items="listing" max-height="420" data-testid="contents-files">
            <template #default="{ item: file }">
              <div class="file-row">
                <v-icon size="18" :icon="item.kind === 'nvs' ? 'mdi-key-outline' : 'mdi-file-outline'" />
                <bdi>{{ file.name }}</bdi>
                <span class="text-caption text-medium-emphasis">{{ file.type ?? (formatBytes(file.size) || '0 B') }}</span>
                <template v-if="file.data">
                  <v-btn icon="mdi-eye-outline" size="small" variant="text" :aria-label="t('previewUx.preview') + ' ' + file.name"
                    @click="select(file.name, file.data)" />
                  <v-btn icon="mdi-download-outline" size="small" variant="text"
                    :aria-label="t('boardUx.download', { name: file.name })" @click="save(file.name, file.data)" />
                </template>
              </div>
            </template>
          </v-virtual-scroll>
        </div>
        <template v-else-if="view.type === 'text'">
          <p v-if="view.clipped" class="text-medium-emphasis">{{ t('contentsUx.clipped') }}</p>
          <pre v-if="view.text" class="source" dir="ltr" data-testid="contents-source">{{ view.text }}</pre>
          <p v-else>{{ t('previewUx.empty') }}</p>
        </template>
        <img v-else-if="view.type === 'raster' && url" :src="url" class="asset"
          :alt="contentTitle(item)" @error="failed = true" />
        <ImageHex v-else-if="view.type === 'binary'" :bytes="view.bytes" :regions="[]"
          @download="(name, data) => emit('download', name, data)" />
      </v-card-text>
      <v-card-actions>
        <v-btn @click="emit('close')">{{ t('filesystem.preview.close') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import type { ContentItem } from '../utils/imageContents';
import { contentTitle, openContent, previewData, type ContentView } from '../utils/imageContentView';
import { hex } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';
import ImageHex from './ImageHex.vue';

const props = defineProps<{ bytes: Uint8Array; item?: ContentItem; openImage: (file: File) => Promise<LocalImage> }>();
const emit = defineEmits<{ close: []; download: [name: string, data: Uint8Array] }>();
const { t } = useI18n();
const root = shallowRef<ContentView>();
const selected = shallowRef<{ name: string; view?: ContentView }>();
const view = computed(() => selected.value ? selected.value.view : root.value);
const failed = ref(false);
const url = ref('');
const query = ref('');
const listing = computed(() => root.value?.type === 'list' ?
  root.value.entries.filter(file => file.name.toLowerCase().includes(query.value.toLowerCase())) : []);

function select(name: string, data: Uint8Array) {
  try { selected.value = { name, view: previewData(data) }; }
  catch { selected.value = { name }; failed.value = true; }
}

function save(name: string, data: Uint8Array) {
  const file = name.split('/').pop() || 'file.bin';
  emit('download', /\.(html?|js|css|svg)$/i.test(file) ? file + '.txt' : file, data);
}

watch(view, (result, _, cleanup) => {
  if (result) failed.value = false;
  if (result?.type !== 'raster') return;
  const value = URL.createObjectURL(result.blob);
  url.value = value;
  cleanup(() => { URL.revokeObjectURL(value); url.value = ''; });
});
watch([() => props.item, () => props.bytes], async ([item, bytes], _, cleanup) => {
  failed.value = false;
  selected.value = undefined;
  root.value = undefined;
  query.value = '';
  if (!item) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  try {
    const result = await openContent(item, bytes, props.openImage, controller.signal);
    if (!controller.signal.aborted) root.value = result;
  } catch {
    if (!controller.signal.aborted) failed.value = true;
  }
}, { immediate: true });
</script>

<style scoped>
.file-row { display: flex; align-items: center; min-height: 44px; gap: 8px; border-bottom: 1px solid rgba(var(--v-border-color), .14); }
.file-row bdi { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.source { white-space: pre-wrap; overflow-wrap: anywhere; font-size: .85rem; line-height: 1.55; unicode-bidi: plaintext; }
@media (max-width: 520px) {
  .file-row { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto auto; gap: 4px; padding-block: 6px; }
  .file-row bdi { grid-column: 2 / -1; }
  .file-row span { grid-column: 2; }
}
.asset { display: block; margin: auto; max-width: 100%; max-height: 58vh; object-fit: contain; }
</style>
