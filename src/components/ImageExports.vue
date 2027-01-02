<template>
  <v-card v-if="image.kind !== 'bundle'" variant="outlined" rounded="lg" data-testid="image-exports">
    <v-card-text>
      <header class="d-flex align-center ga-2 mb-2">
        <v-icon color="primary" icon="mdi-download-outline" />
        <h2 class="text-h6">{{ t('exportUx.title') }}</h2>
      </header>
      <v-progress-linear v-if="!data && !failed" indeterminate :aria-label="t('exportUx.hash')" />
      <v-alert v-if="failed" type="error" variant="tonal" density="compact" role="alert">
        {{ t('exportUx.failed') }}
      </v-alert>
      <template v-if="data">
        <p class="text-body-2">{{ t('exportUx.description') }}</p>
        <div class="fingerprint my-3">
          <strong>{{ t('exportUx.hash') }}</strong>
          <code v-if="data.report.sha256" data-testid="image-sha256">{{ data.report.sha256 }}</code>
          <span v-else>{{ t('binaryUx.unchecked') }}</span>
        </div>
        <v-alert v-if="!data.report.sha256 || data.report.partitions.some(p => p.sha256 === null)"
          type="warning" variant="tonal" density="compact" class="mb-3">{{ t('exportUx.unavailable') }}</v-alert>
        <div class="actions">
          <slot />
          <v-btn variant="tonal" color="primary" prepend-icon="mdi-file-document-outline" data-testid="image-report-text"
            @click="saveText('inspection.txt', textReport(data.report, t))">{{ t('exportUx.text') }}</v-btn>
          <v-btn variant="tonal" color="primary" prepend-icon="mdi-code-json" data-testid="image-report-json"
            @click="saveText('inspection.json', JSON.stringify(data.report, null, 2))">{{ t('exportUx.json') }}</v-btn>
        </div>
        <v-divider v-if="data.report.partitions.length || data.apps.length" class="my-4" />
        <p v-if="data.files.length || data.apps.length" class="text-body-2 mb-2">
          <v-icon icon="mdi-shield-lock-outline" color="primary" size="small" class="me-1" />
          {{ t('exportUx.private') }}
        </p>
        <template v-if="data.report.partitions.length">
          <h3 class="text-subtitle-1 font-weight-bold">{{ t('navigation.partitions') }}</h3>
          <v-alert v-if="data.report.partial" type="warning" variant="tonal" density="compact" class="my-2">
            {{ t('exportUx.partial') }}
          </v-alert>
          <p v-if="data.files.length" class="text-body-2 mb-1">{{ t('exportUx.zipHint') }}</p>
          <p class="text-body-2 mb-3">{{ t(data.csv ? 'exportUx.names' : 'exportUx.unsafe') }}</p>
          <div class="actions">
            <v-btn v-if="data.csv" variant="tonal" prepend-icon="mdi-table-arrow-down" data-testid="image-csv"
              @click="saveText('partitions.csv', data.csv)">{{ t('exportUx.csv') }}</v-btn>
            <v-btn v-if="data.files.length" variant="tonal" prepend-icon="mdi-folder-zip-outline" data-testid="image-zip"
              @click="saveZip">{{ t('exportUx.zip', { count: data.files.length }) }}</v-btn>
          </div>
        </template>
        <template v-if="data.apps.length">
          <h3 class="text-subtitle-1 font-weight-bold mt-4">{{ t('navigation.apps') }}</h3>
          <p class="text-body-2 mb-3">{{ t('exportUx.apps') }}</p>
          <div class="actions">
            <v-btn v-for="app in data.apps" :key="app.offset" variant="tonal" prepend-icon="mdi-download"
              :data-testid="'image-app-' + app.offset" @click="emit('download', app.name, app.bytes)">
              {{ app.target ?? t('binaryUx.application') }} · {{ hex(app.offset) }} · {{ formatBytes(app.bytes.length) }}
            </v-btn>
          </div>
        </template>
      </template>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import { hex } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';
import { exportZip, inspectExports, textReport, type ImageExports } from '../utils/imageExports';

const props = defineProps<{ image: LocalImage }>();
const emit = defineEmits<{ download: [name: string, data: Uint8Array] }>();
const { t } = useI18n();
const data = shallowRef<ImageExports>();
const failed = ref(false);

watch(() => props.image, async (image, _, cleanup) => {
  data.value = undefined;
  failed.value = false;
  if (image.kind === 'bundle') return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  try {
    const result = await inspectExports(image, controller.signal);
    if (!controller.signal.aborted) data.value = result;
  } catch {
    if (!controller.signal.aborted) failed.value = true;
  }
}, { immediate: true });

function saveText(name: string, content: string) {
  emit('download', name, new TextEncoder().encode(content));
}

function saveZip() {
  if (!data.value) return;
  try {
    failed.value = false;
    emit('download', 'partitions.zip', exportZip(data.value));
  } catch {
    failed.value = true;
  }
}
</script>

<style scoped>
.actions, .fingerprint { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.fingerprint { padding: 10px 12px; border-radius: 8px; background: rgba(var(--v-theme-on-surface), .05); }
.fingerprint code { user-select: all; overflow-wrap: anywhere; }
.actions .v-btn { max-width: 100%; min-height: 36px; height: auto; padding-block: 8px; }
.actions :deep(.v-btn__content) { white-space: normal; overflow-wrap: anywhere; }
</style>
