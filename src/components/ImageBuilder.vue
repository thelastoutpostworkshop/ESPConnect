<template>
  <v-card variant="outlined" class="image-builder" data-testid="image-builder">
    <v-card-text>
      <h2 class="text-h6 mb-1">{{ t('builderUx.title') }}</h2>
      <p class="text-medium-emphasis mb-5">{{ t('builderUx.hint') }}</p>
      <div class="inputs">
        <v-file-input :key="picker" multiple hide-details variant="outlined" density="comfortable"
          accept=".bin,.img,.app,.littlefs,.spiffs,.fat,.fatfs,application/octet-stream"
          prepend-icon="" prepend-inner-icon="mdi-file-plus-outline" :label="t('builderUx.add')"
          data-testid="builder-files" :loading="busy" :disabled="busy" @update:model-value="select" />
        <v-select v-model="capacity" :items="capacities" :label="t('builderUx.capacity')" data-testid="builder-capacity"
          hide-details variant="outlined" density="comfortable" :disabled="busy" />
        <v-select v-model="target" :items="targets" :label="t('builderUx.target')" data-testid="builder-target"
          hide-details variant="outlined" density="comfortable" :disabled="busy" />
      </div>
      <v-alert v-if="error" type="error" variant="tonal" class="mt-3" role="alert">{{ t(error) }}</v-alert>

      <template v-if="parts.length">
        <div class="d-flex justify-space-between text-caption mt-4">
          <span>{{ hex(0) }}</span>
          <span>{{ formatBytes(used) }} / {{ capacity / MiB }} MiB</span>
          <span>{{ hex(capacity - 1) }}</span>
        </div>
        <div class="layout" aria-hidden="true">
          <template v-for="(row, i) in layout.rows" :key="i">
            <span v-if="row.start >= 0 && row.start < capacity && row.part.bytes.length"
              :style="{ left: row.start / capacity * 100 + '%', width: row.part.bytes.length / capacity * 100 + '%',
                background: color(i, !!row.issue) }" :title="row.part.name" />
          </template>
        </div>
        <details v-if="table?.length" class="mt-3">
          <summary>{{ t('firmwareUx.table') }} ({{ table.length }})</summary>
          <div v-for="slot in table" :key="slot.offset" class="slot">
            <bdi>{{ slot.label }}</bdi><code>{{ hex(slot.offset) }}</code><span>{{ formatBytes(slot.size) }}</span>
          </div>
        </details>
        <div v-for="(row, i) in layout.rows" :key="i" class="piece" data-testid="builder-piece">
          <div class="description">
            <span class="swatch" :style="{ background: color(i, !!row.issue) }" />
            <div>
              <strong><bdi>{{ row.part.name }}</bdi></strong>
              <div class="text-medium-emphasis">
                {{ formatBytes(row.part.bytes.length) || '—' }} ·
                <template v-if="row.part.binary">
                  {{ t('binaryUx.' + row.part.binary.role) }} · {{ row.part.binary.target || hex(row.part.binary.id) }}
                </template>
                <template v-else>{{ t(row.part.table ? 'firmwareUx.table' : 'builderUx.raw') }}</template>
                <template v-if="row.slot"> · <bdi>{{ row.slot.label }}</bdi></template>
              </div>
            </div>
          </div>
          <v-text-field :model-value="row.input" :label="t('partitions.table.offset')" :disabled="busy"
            :aria-label="t('partitions.table.offset') + ' · ' + row.part.name" :error="!!row.issue"
            hide-details density="compact" variant="outlined" :data-testid="'builder-offset-' + i"
            @update:model-value="value => row.part.offset = value" />
          <v-btn variant="text" :disabled="busy" icon="mdi-close" size="44"
            :aria-label="t('builderUx.remove', { file: row.part.name })" @click="parts.splice(i, 1)" />
          <div v-if="row.issue" class="issue text-error">{{ t(row.issue) }}</div>
        </div>
      </template>

      <div class="export">
        <div class="d-flex align-center ga-2" role="status">
          <template v-if="layout.valid && !busy">
            <v-icon color="success" icon="mdi-check-circle-outline" />
            {{ t('builderUx.valid') }}
          </template>
        </div>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-download" data-testid="builder-export"
          :disabled="busy || !layout.valid" @click="download">{{ t('builderUx.export') }}</v-btn>
      </div>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ImageSource } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { imageTargetIds, imageTargetName } from '../utils/espImageTargets';
import { hex } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';
import { addImageParts, imageCapacities, imageLayout, mergeImage, MiB, type ImagePart } from '../utils/imageBuilder';

const props = defineProps<{
  files: ImageSource[];
  parseTable: (bytes: Uint8Array) => PartitionTableEntry[] | undefined;
}>();
const emit = defineEmits<{ download: [name: string, bytes: Uint8Array] }>();
const { t } = useI18n();
const capacities = imageCapacities.map(size => ({ title: size + ' MiB', value: size * MiB }));
const targets = computed(() => [
  { title: t('builderUx.auto'), value: -1 },
  ...imageTargetIds.map(id => ({ title: imageTargetName(id)!, value: id })),
]);

const parts = ref<ImagePart[]>([]);
const capacity = ref(4 * MiB);
const target = ref(-1);
const chip = computed(() => target.value < 0 ? undefined : target.value);
const layout = computed(() => imageLayout(parts.value, capacity.value, chip.value));
const table = computed(() => parts.value.find(p => p.table)?.table);
const used = computed(() => parts.value.reduce((sum, p) => sum + p.bytes.length, 0));
const color = (index: number, error: boolean) => error ? 'rgb(var(--v-theme-error))' : 'hsl(' + (205 + index * 137) % 360 + ' 66% 52%)';

const picker = ref(0);
const busy = ref(false);
const error = ref('');
let generation = 0;

watch(() => props.files, (files, previous) => {
  if (previous?.length === files.length && files.every((p, i) =>
    p.file === previous[i].file && p.offset === previous[i].offset)) return;
  parts.value = [];
  void add(files);
}, { immediate: true });

function select(input: File | File[] | null) {
  if (!input || busy.value) return;
  const files = Array.isArray(input) ? input : [input];
  if (files.length) void add(files.map(file => ({ file })));
}

async function add(files: ImageSource[]) {
  const id = ++generation;
  error.value = '';
  busy.value = true;
  try {
    const next = await addImageParts(parts.value, files, props.parseTable);
    if (generation === id) parts.value = next;
  } catch (e) {
    if (generation === id) error.value = e instanceof RangeError ? 'builderUx.limit' : 'builderUx.readError';
  } finally {
    if (generation === id) {
      busy.value = false;
      picker.value++;
    }
  }
}

function download() {
  if (!busy.value && layout.value.valid) emit('download', 'merged.bin', mergeImage(parts.value, capacity.value, chip.value));
}
</script>

<style scoped>
.image-builder { container-type: inline-size; overflow-wrap: anywhere; }
.inputs, .piece, .slot { display: grid; gap: 12px; align-items: center; }
.inputs { grid-template-columns: minmax(0, 2fr) minmax(130px, 1fr) minmax(160px, 1fr); }
.layout {
  height: 26px;
  position: relative;
  border-radius: 6px;
  overflow: hidden;
  background: repeating-linear-gradient(130deg, rgba(var(--v-theme-on-surface), .1) 0 4px, transparent 4px 8px);
  border: 1px solid rgba(var(--v-theme-on-surface), .16);
}
.layout span { position: absolute; min-width: 2px; height: 100%; }
summary { padding-block: 12px; cursor: pointer; font-weight: 600; }
.slot { grid-template-columns: 1fr auto auto; padding: 6px 12px; }
.slot:nth-child(even) { background: rgba(var(--v-theme-on-surface), .05); }
.piece { grid-template-columns: minmax(0, 1fr) 150px 44px; padding-block: 13px; gap: 6px 12px; }
.piece + .piece, .export { border-top: 1px solid rgba(var(--v-theme-on-surface), .14); }
.description, .export { display: flex; align-items: center; gap: 12px; }
.swatch { flex: none; width: 12px; height: 12px; border-radius: 3px; }
.issue { grid-column: 1 / -1; padding-inline-start: 24px; }
.export { flex-wrap: wrap; justify-content: space-between; padding-top: 16px; }
.export .v-btn { height: auto; min-height: 44px; }
.export :deep(.v-btn__content) { white-space: normal; }
@container (max-width: 620px) {
  .inputs { grid-template-columns: minmax(0, 1fr); }
  .piece { grid-template-columns: minmax(0, 1fr) 44px; }
  .description { grid-column: 1 / -1; }
  .issue { padding-inline-start: 0; }
  .export .v-btn { width: 100%; }
}
</style>
