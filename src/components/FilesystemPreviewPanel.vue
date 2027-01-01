<template>
  <v-dialog :model-value="!!file" :aria-label="file?.path" location="right" transition="slide-x-reverse-transition"
    width="min(100%, 640px)" height="100%" max-width="100%" max-height="100%" scrollable
    :content-props="{ style: { margin: 0 } }" @update:model-value="value => { if (!value) close(); }">
    <v-card v-if="file" rounded="0" data-testid="filesystem-preview">
      <div class="d-flex align-center ga-1 pa-3">
        <v-icon start>mdi-eye-outline</v-icon>
        <strong>{{ t('previewUx.preview') }}</strong>
        <v-spacer />
        <template v-if="candidates.length > 1">
          <v-btn v-for="step in [-1, 1]" :key="step" :icon="step < 0 ? 'mdi-chevron-left' : 'mdi-chevron-right'"
            :aria-label="step < 0 ? t('previewUx.previous') : t('previewUx.next')"
            :title="step < 0 ? t('previewUx.previous') : t('previewUx.next')"
            :disabled="busy || position < 0 || !candidates[position + step]" variant="text" size="small" @click="navigate(step)" />
        </template>
        <v-btn icon="mdi-close" :aria-label="t('filesystem.preview.close')" variant="text" size="small" @click="close" />
      </div>
      <v-divider />
      <v-card-text>
        <div aria-live="polite">
          <bdi class="file-path">{{ file.path }}</bdi>
          <div class="text-caption text-medium-emphasis mb-4">
            {{ t('filesystem.inspection.bytes', { count: file.size.toLocaleString(locale) }) }}
          </div>
        </div>
        <v-alert v-if="failed" variant="tonal" type="warning">{{ t('previewUx.unavailable') }}</v-alert>
        <v-alert v-else-if="!file.size" variant="tonal" type="info">{{ t('previewUx.empty') }}</v-alert>
        <img v-else-if="file.mode === 'image'" :src="file.url" :alt="file.path" @error="failed = true" />
        <audio v-else-if="file.mode === 'audio'" :src="file.url" controls preload="metadata" @error="failed = true" />
        <pre v-else class="spiffs-viewer__content" dir="auto">{{ file.text }}</pre>
      </v-card-text>
      <v-divider />
      <v-card-actions class="flex-wrap pa-3">
        <v-btn prepend-icon="mdi-download" :disabled="busy" @click="emit('download', file.path)">
          {{ t('filesystem.preview.download') }}
        </v-btn>
        <v-btn v-if="editable && file.canEdit" variant="tonal" color="primary" prepend-icon="mdi-pencil"
          :disabled="busy" @click="edit">{{ t('previewUx.edit') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { SPIFFS_VIEWER_DECODER, SPIFFS_VIEWER_MAX_BYTES } from '../constants/filesystems';
import type { FilePreviewInfo } from '../types/filesystem';
import type { LittlefsEntry } from '../types/littlefs';
import { decodeText, textFile, type FileTools } from '../utils/filesystemTools';

const props = defineProps<{
  tools: FileTools;
  busy: boolean;
  editable: boolean;
  files?: LittlefsEntry[];
  resolvePreview?: (name: string) => FilePreviewInfo | null;
}>();
const emit = defineEmits<{ download: [path: string]; edit: [path: string] }>();
const { t, locale } = useI18n();

type Preview = {
  path: string;
  mode: FilePreviewInfo['mode'];
  size: number;
  canEdit: boolean;
  text?: string;
  url?: string;
};

const file = shallowRef<Preview | null>(null);
const failed = ref(false);
const candidates = computed(() => (props.files ?? []).filter(item =>
  item.type === 'file' && item.size <= SPIFFS_VIEWER_MAX_BYTES &&
  (props.resolvePreview?.(item.name) || textFile(item.name))));
const position = computed(() => candidates.value.findIndex(item => item.path === file.value?.path));

function navigate(step: number) {
  const item = candidates.value[position.value + step];
  if (item) open(item.path, props.resolvePreview?.(item.name));
}

function close() {
  if (file.value?.url) URL.revokeObjectURL(file.value.url);
  file.value = null;
}

function open(path: string, info?: FilePreviewInfo | null) {
  if (props.busy || (!info && !textFile(path))) return;
  const bytes = props.tools.getFile(path, true);
  if (!bytes || bytes.length > SPIFFS_VIEWER_MAX_BYTES) return;
  close();
  failed.value = false;
  const mode = info?.mode ?? 'text';
  const preview: Preview = { path, mode, size: bytes.length, canEdit: false };
  if (mode === 'text') {
    preview.text = SPIFFS_VIEWER_DECODER.decode(bytes);
    preview.canEdit = textFile(path) && decodeText(bytes) !== undefined;
  } else if (bytes.length) {
    // Media only goes to image/audio elements. HTML and other text are never rendered as markup.
    preview.url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: info?.mime }));
  }
  file.value = preview;
}

function edit() {
  if (!file.value?.canEdit || !props.editable || props.busy) return;
  const { path } = file.value;
  close();
  emit('edit', path);
}

onBeforeUnmount(close);
defineExpose({ open, close });
</script>

<style scoped>
.file-path {
  display: block;
  overflow-wrap: anywhere;
  font-size: 1.1rem;
  font-weight: 600;
}
.spiffs-viewer__content {
  font: 0.9rem/1.55 ui-monospace, monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  tab-size: 2;
  padding: 14px;
  border-radius: 6px;
  background: rgba(var(--v-theme-on-surface), .06);
}
img, audio {
  display: block;
  max-width: 100%;
  margin-inline: auto;
}
audio { width: 100%; }
</style>
