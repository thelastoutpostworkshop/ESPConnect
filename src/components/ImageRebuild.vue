<template>
  <v-card class="image-rebuild" variant="outlined" data-testid="image-rebuild">
    <v-card-text>
      <h2 class="text-h6 mb-1">{{ t('rebuildUx.title') }}</h2>
      <v-alert v-if="!review.valid" type="warning" variant="tonal">{{ t('rebuildUx.partial') }}</v-alert>
      <template v-else>
        <p class="text-medium-emphasis mb-3">{{ t('replacementUx.hint') }}</p>
        <div v-if="choices.length" class="replacements">
          <v-select v-model="target" :items="choices" :disabled="busy || reading" variant="outlined" density="comfortable"
            hide-details :label="t('navigation.partitions')" data-testid="replace-slot" @update:model-value="error = false" />
          <v-file-input :key="picker" accept=".bin,.img,.spiffs,.littlefs,.fatfs,.fat" :disabled="busy || reading || target == null"
            variant="outlined" density="comfortable" hide-details :loading="reading" prepend-icon="" prepend-inner-icon="mdi-file-replace-outline"
            :label="t('replacementUx.replace')" data-testid="replace-file" @update:model-value="replace" />
        </div>
        <v-alert v-if="error" type="warning" variant="tonal" class="mb-2">{{ t('replacementUx.failed') }}</v-alert>
      </template>
      <div v-for="({ draft, entry, format, changedSectors, issue }, i) of review.rows"
        :key="draft.offset" class="draft" data-testid="rebuild-draft">
        <v-checkbox v-model="selected" multiple hide-details :value="draft.offset" color="primary"
          :disabled="!!issue || busy" :data-testid="'rebuild-select-' + i">
          <template #label>
            <span>
              <strong><bdi>{{ entry?.label || t('partitions.unnamed') }}</bdi></strong>
              <bdi v-if="draft.source" class="d-block">{{ draft.source }}</bdi>
              <span class="d-block text-caption">
                <code>{{ hex(draft.offset) }}</code> · {{ formatBytes(draft.bytes.length) || '—' }}
                <template v-if="format"> · {{ formats[format] }}</template>
              </span>
            </span>
          </template>
        </v-checkbox>
        <div class="summary">
          <span v-if="issue && review.valid" class="text-warning">
            {{ t(issue === 'unchanged' ? 'editorUx.identical' : 'rebuildUx.' + issue) }}
          </span>
          <span v-else-if="!issue">{{ t('rebuildUx.changed', { sectors: changedSectors }) }}</span>
        </div>
        <v-btn variant="text" size="44" icon="mdi-delete-outline" :disabled="busy"
          :aria-label="t('rebuildUx.discard') + ' · ' + (entry?.label || hex(draft.offset))"
          :title="t('rebuildUx.discard')" :data-testid="'rebuild-discard-' + i" @click="confirming = draft.offset" />
        <div v-if="confirming === draft.offset" class="confirm">
          <span>{{ t('replacementUx.discard') }}</span>
          <v-btn variant="text" @click="confirming = null">{{ t('dialogs.cancel') }}</v-btn>
          <v-btn variant="tonal" color="error" data-testid="rebuild-confirm"
            @click="confirming = null; emit('discard', draft.offset)">{{ t('rebuildUx.discard') }}</v-btn>
        </div>
      </div>
      <template v-if="drafts.length && review.valid">
        <div class="footer">
          <div role="status">
            {{ t('editorUx.selected', { count: chosen.length }) }} ·
            {{ t('rebuildUx.changed', { sectors: total }) }}
            <div class="text-medium-emphasis"><bdi>{{ image.name }}</bdi> · {{ formatBytes(image.flashBytes) }}</div>
          </div>
          <v-btn variant="flat" color="primary" prepend-icon="mdi-download" data-testid="rebuild-export"
            :disabled="reading || busy || !chosen.length || confirming !== null" :loading="busy"
            @click="download">{{ t('rebuildUx.export') }}</v-btn>
        </div>
        <v-alert v-if="status" class="mt-3" :type="status === 'failed' ? 'error' : 'success'"
          variant="tonal" role="status">{{ t('rebuildUx.' + status) }}</v-alert>
      </template>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage, OfflineImage } from '../services/deviceBackend';
import { hex } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';
import { prepareReplacement, replaceable, rebuildImage, reviewDrafts, type ImageDraft } from '../utils/imageRebuild';

const props = defineProps<{
  image: OfflineImage;
  drafts: readonly ImageDraft[];
  reopen: (file: File) => Promise<LocalImage>;
}>();
const emit = defineEmits<{ download: [name: string, bytes: Uint8Array]; discard: [offset: number]; replace: [draft: ImageDraft] }>();
const { t } = useI18n();
const formats = { fatfs: 'FATFS', spiffs: 'SPIFFS', littlefs: 'LittleFS' };
const selected = ref<number[]>([]);
const confirming = ref<number | null>(null);
const busy = ref(false);
const status = ref<'failed' | 'verified' | null>(null);
const review = computed(() => reviewDrafts(props.image, props.drafts));
const chosen = computed(() => review.value.rows.filter(row => !row.issue && selected.value.includes(row.draft.offset)));
const total = computed(() => chosen.value.reduce((sum, row) => sum + row.changedSectors, 0));

const reading = ref(false);
const picker = ref(0);
const error = ref(false);
const target = ref<number>();
const choices = computed(() => props.image.table.entries.filter(p => replaceable(p) &&
  !props.drafts.some(d => d.offset === p.offset)).map(p => ({
    title: [p.label, p.type === 0 ? t('binaryUx.application') : p.detectedFilesystem, hex(p.offset), formatBytes(p.size)].join(' · '),
    value: p.offset,
  })));
let disposed = false;
onUnmounted(() => { disposed = true; });
async function replace(input: File | File[] | null) {
  const file = Array.isArray(input) ? input[0] : input;
  if (!file || reading.value || busy.value || target.value == null) return;
  reading.value = true;
  error.value = false;
  try {
    const draft = await prepareReplacement(props.image, target.value, file);
    if (!disposed) {
      emit('replace', draft);
      target.value = undefined;
    }
  } catch { error.value = true; }
  finally { reading.value = false; picker.value++; }
}

let controller: AbortController | undefined;
onUnmounted(() => controller?.abort());
watch(review, () => {
  controller?.abort();
  confirming.value = null;
  selected.value = [];
  busy.value = false;
});
watch(selected, () => { status.value = null; });

async function download() {
  if (busy.value || !chosen.value.length) return;
  controller = new AbortController();
  const { signal } = controller;
  status.value = null;
  busy.value = true;
  try {
    const drafts = chosen.value.map(row => row.draft);
    const result = await rebuildImage(props.image, drafts, props.reopen, signal);
    if (!signal.aborted) {
      status.value = 'verified';
      emit('download', result.name, result.bytes);
    }
  } catch {
    if (!signal.aborted) status.value = 'failed';
  } finally {
    if (!signal.aborted) busy.value = false;
  }
}
</script>

<style scoped>
.image-rebuild { container-type: inline-size; overflow-wrap: anywhere; }
.replacements { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit,minmax(min(100%,260px),1fr)); margin-block: 16px; }
.draft, .footer { border-top: 1px solid rgba(var(--v-theme-on-surface), .15); }
.draft { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 44px; gap: 4px 12px; align-items: center; padding-block: 10px; }
.draft :deep(.v-label) { opacity: 1; }
.footer, .confirm { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: space-between; padding-top: 16px; }
.confirm { grid-column: 1 / -1; justify-content: flex-end; }
.confirm span { margin-inline-end: auto; }
.footer .v-btn, .confirm .v-btn { height: auto; min-height: 44px; }
.footer :deep(.v-btn__content), .confirm :deep(.v-btn__content) { white-space: normal; }
@container (max-width: 580px) {
  .draft { grid-template-columns: minmax(0, 1fr) 44px; }
  .summary { grid-column: 1 / -1; grid-row: 2; padding-inline-start: 40px; }
  .footer .v-btn { width: 100%; }
}
</style>
