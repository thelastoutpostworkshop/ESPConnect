<template>
  <div v-if="readError" class="partitions-empty">
    <v-alert type="error" variant="tonal" border="start" class="partitions-empty__alert">
      <div class="partitions-empty__title">{{ t('partitions.error.title') }}</div>
      <div class="partitions-empty__subtitle">
        {{ t(typeof readError === 'string' ? 'partitions.error.message' : 'partitions.invalidTable') }}
      </div>
      <div v-if="typeof readError === 'string'" class="partitions-empty__detail">
        {{ t('partitions.error.detail', { error: readError }) }}
      </div>
    </v-alert>
  </div>
  <div v-else-if="!partitionSegments.length" class="partitions-empty">
    <v-card :class="[
      'partitions-empty__card',
      { 'partitions-empty__card--disconnected': !connected },
    ]" variant="tonal">
      <v-card-text class="partitions-empty__body">
        <v-avatar class="partitions-empty__avatar" size="70">
          <v-icon size="34">mdi-table-refresh</v-icon>
        </v-avatar>
        <div class="partitions-empty__text">
          <div class="partitions-empty__title">{{ t('partitions.empty.title') }}</div>
          <div class="partitions-empty__subtitle">
            {{ emptySubtitle }}
          </div>
        </div>
      </v-card-text>
    </v-card>
  </div>
  <div v-else class="partition-view" :class="{ 'partition-view--detected': showDetectedFilesystem }">
    <v-card variant="tonal" prepend-icon="mdi-table">
      <template v-slot:title>
        <div class="partition-title">
          <span class="font-weight-black">{{ partitionCardTitle }}</span>
          <span class="partition-used">{{ t('partitions.usageSummary', { size: totalUsedDisplay }) }}</span>
        </div>
      </template>
      <v-alert v-if="showUnusedAlert" type="warning" variant="tonal" class="unused-alert">
        <div>
          {{ t('partitions.alerts.unusedFlash.detected', {
            amount: unusedReadable,
            bytes: unusedBytesDisplay,
          }) }}
        </div>
        <div>
          {{ t('partitions.alerts.unusedFlash.learn') }}
          <a href="https://youtu.be/EuHxodrye6E" target="_blank" rel="noopener noreferrer">
            {{ t('partitions.alerts.resources.tutorial') }}
          </a>
          {{ t('partitions.alerts.unusedFlash.or') }}
          <a
            :href="partitionBuilderUrl"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ t('partitions.alerts.resources.builder') }}
          </a>.
        </div>
      </v-alert>
      <v-alert v-else type="info" variant="tonal" class="unused-alert">
        {{ t('partitions.alerts.customizePrompt') }}
        <a href="https://youtu.be/EuHxodrye6E" target="_blank" rel="noopener noreferrer">
          {{ t('partitions.alerts.resources.tutorial') }}
        </a>
        {{ t('partitions.alerts.customizeOr') }}
        <a
          :href="partitionBuilderUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ t('partitions.alerts.resources.builder') }}
        </a>.
      </v-alert>
      <div class="partition-map">
        <VTooltip v-for="segment in partitionSegments" :key="segment.key" location="top" :open-delay="120"
          transition="fade-transition">
          <template #activator="{ props }">
            <button v-bind="props" type="button" :disabled="segment.isUnused"
              :aria-label="segment.label + ' ' + segment.offsetHex" :aria-pressed="selectedOffset === segment.offset"
              @click="selectSegment(segment.offset)" :class="[
              'partition-segment',
              {
                'partition-segment--unused': segment.isUnused,
                'partition-segment--reserved': segment.isReserved,
              },
            ]" :style="{
              width: segment.width,
              flexBasis: segment.width,
              backgroundColor: segment.color,
              backgroundImage: segment.backgroundImage || undefined,
            }">
              <span v-if="segment.showLabel" class="partition-label">
                {{ segment.label || t('partitions.unnamed') }}
              </span>
              <span v-if="segment.showMeta" class="partition-meta">
                {{ segment.sizeText }} - {{ segment.offsetHex }}
              </span>
            </button>
          </template>
          <template #default>
            <div class="partition-tooltip">
              <div class="partition-tooltip__title">{{ segment.label || t('partitions.unnamed') }}</div>
              <div v-for="line in segment.tooltipLines" :key="line" class="partition-tooltip__line">
                {{ line }}
              </div>
            </div>
          </template>
        </VTooltip>
      </div>
      <v-table density="comfortable" class="mt-4">
        <thead>
          <tr>
          <th>{{ t('partitions.table.label') }}</th>
          <th>{{ t('partitions.table.type') }}</th>
          <th>{{ t('partitions.table.subtype') }}</th>
          <th v-if="showDetectedFilesystem">{{ t('partitions.table.detectedFilesystem') }}</th>
          <th>{{ t('partitions.table.offset') }}</th>
          <th>{{ t('partitions.table.size') }}</th>
          <th class="text-end">{{ t('boardUx.actions') }}</th>
          </tr>
        </thead>
        <tbody>
            <tr v-for="entry in formattedPartitions" :key="entry.offset" class="partition-table-row"
              :id="'partition-' + entry.offset" :class="{ 'partition-selected': selectedOffset === entry.offset }">
              <td>
                <div class="partition-table-label">
                  <span class="partition-color-pip" :style="{
                    backgroundColor: entry.color,
                    backgroundImage: entry.backgroundImage || undefined,
                  }"></span>
                <span>{{ entry.label || t('partitions.unnamed') }}</span>
                </div>
                <v-chip v-if="availableBytes" class="ms-1" size="small" data-testid="coverage"
                  :color="entry.offset + entry.size <= availableBytes ? 'success' : 'warning'">
                  {{ t(entry.offset >= availableBytes ? 'imageLab.missing' :
                    entry.offset + entry.size > availableBytes ? 'imageLab.partial' : 'imageLab.complete') }}
                </v-chip>
                <div class="partition-mobile-meta text-caption">{{ entry.offsetHex }} · {{ entry.sizeText }}</div>
                <div class="partition-mobile-meta text-caption">{{ entry.subtypeLabel }}</div>
              </td>
              <td>{{ entry.typeLabel }}</td>
              <td>{{ entry.subtypeLabel }}</td>
              <td v-if="showDetectedFilesystem">
                <template v-if="entry.detectedFilesystem === 'unverified'">
                  <v-btn v-if="checkingOffset !== entry.offset" size="small" variant="text" color="primary"
                    :disabled="checkDisabled" @click="emit('check-erased', entry.offset)">
                    {{ t('partitions.table.checkErased') }}
                  </v-btn>
                  <div v-else class="d-flex align-center ga-1" aria-live="polite">
                    <v-btn size="small" variant="text" disabled>
                      <v-progress-circular indeterminate :size="14" :width="2" class="mr-2" />
                      {{ t('partitions.table.checkingErased') }}
                    </v-btn>
                    <v-btn icon="mdi-close" size="x-small" variant="text" :aria-label="t('dialogs.cancel')"
                      :title="t('dialogs.cancel')" @click="emit('cancel-check')" />
                  </div>
                </template>
                <div v-else-if="entry.detectedFilesystem === 'erased'" class="d-flex flex-wrap align-center ga-1">
                  {{ filesystemLabel(entry) }}
                  <v-btn v-if="!hideCreate" variant="text" size="small" color="primary" :disabled="checkDisabled"
                    @click="emit('create-filesystem', entry.offset)">
                    {{ t('partitions.create.title') }}
                  </v-btn>
                </div>
                <template v-else>{{ filesystemLabel(entry) }}</template>
              </td>
              <td>
                <v-btn v-if="showHex && (!availableBytes || entry.offset < availableBytes)" size="small" variant="text"
                  color="primary" :title="t('hexUx.title')" @click="emit('hex', entry.offset)">{{ entry.offsetHex }}</v-btn>
                <template v-else>{{ entry.offsetHex }}</template>
              </td>
              <td>{{ entry.sizeText }}</td>
              <td class="text-end">
                <div v-if="!availableBytes || entry.offset + entry.size <= availableBytes" class="d-flex flex-wrap justify-end align-center">
                  <v-btn v-if="targets?.has(entry.offset)" color="primary" variant="text" size="small"
                    class="partition-open" :disabled="actionsDisabled" @click="emit('open', entry.offset)">
                    {{ actionLabel(entry.offset) }}
                  </v-btn>
                  <v-btn v-else-if="entry.detectedFilesystem === 'unknown'" variant="text" size="small"
                    color="primary" @click="unknown = entry">{{ t('boardUx.why') }}</v-btn>
                  <v-btn icon="mdi-download-outline" variant="text" size="small" :disabled="actionsDisabled"
                    :aria-label="t('boardUx.download', { name: entry.label || entry.offsetHex })"
                    :title="t('boardUx.download', { name: entry.label || entry.offsetHex })"
                    @click="emit('download', entry.offset)" />
                </div>
              </td>
          </tr>
        </tbody>
      </v-table>
    </v-card>
    <v-dialog :model-value="!!unknown" max-width="440" @update:model-value="unknown = null">
      <v-card v-if="unknown" :title="unknown.label + ' · ' + unknown.offsetHex">
        <v-card-text>{{ t('boardUx.unknown') }}</v-card-text>
        <v-card-actions class="flex-wrap">
          <v-btn @click="unknown = null">{{ t('dialogs.cancel') }}</v-btn>
          <v-btn color="primary" :disabled="actionsDisabled" @click="emit('download', unknown.offset); unknown = null">
            {{ t('boardUx.download', { name: unknown.label }) }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

  </div>


</template>

<script setup lang="ts">
import { computed, onMounted, ref, toRefs, watch } from 'vue';
import { useGoTo } from 'vuetify';
import { useI18n } from 'vue-i18n';
import type { FormattedPartitionRow, PartitionSegment, UnusedFlashSummary } from '../types/partitions';
import {
  buildPartitionCsv,
  encodeCsvAsBase64,
  formatBytes,
  isReservedPartition,
} from '../utils/partitionCsv';

const emit = defineEmits<{
  open: [offset: number];
  hex: [offset: number];
  download: [offset: number];
  'check-erased': [offset: number];
  'cancel-check': [];
  'create-filesystem': [offset: number];
}>();

const props = withDefaults(
  defineProps<{
    showHex?: boolean;
    availableBytes?: number;
    partitionSegments?: PartitionSegment[];
    formattedPartitions?: FormattedPartitionRow[];
    showDetectedFilesystem?: boolean;
    hideCreate?: boolean;
    checkDisabled?: boolean;
    actionsDisabled?: boolean;
    targets?: ReadonlyMap<number, string>;
    checkingOffset?: number;
    unusedSummary?: UnusedFlashSummary | null;
    flashSizeLabel?: string | null;
    connected?: boolean;
    readError?: string | { reason: 'invalid' } | null;
  }>(),
  {
    partitionSegments: () => [],
    formattedPartitions: () => [],
    showDetectedFilesystem: false,
    unusedSummary: null,
    flashSizeLabel: '',
    connected: false,
    readError: null,
  },
);

const { partitionSegments, formattedPartitions, unusedSummary, flashSizeLabel, connected, readError } = toRefs(props);
const { t } = useI18n();

const selectedOffset = ref<number | null>(null);
const unknown = ref<FormattedPartitionRow | null>(null);
const goTo = useGoTo();
watch(connected, () => { selectedOffset.value = null; unknown.value = null; });
function selectSegment(offset: number) {
  selectedOffset.value = offset;
  void goTo('#partition-' + offset, { offset: -130, duration: 180 });
}

function actionLabel(offset: number) {
  const target = props.targets?.get(offset);
  if (target === 'nvs') return t('boardUx.nvs');
  return t(target === 'apps' ? 'boardUx.details' : 'boardUx.open');
}

function filesystemLabel(entry: FormattedPartitionRow) {
  switch (entry.detectedFilesystem) {
    case 'littlefs':
      return entry.diskVersion ? t('filesystem.versionLabel', { version: entry.diskVersion }) : 'LittleFS';
    case 'fatfs':
      return entry.fatBits ? t('filesystem.inspection.fatFormat', { bits: entry.fatBits }) : 'FATFS';
    case 'spiffs':
      return 'SPIFFS';
    case 'erased':
      return t('partitions.table.unformattedFilesystem');
    case 'unknown':
      return t('partitions.table.unknownFilesystem');
    default:
      return '—';
  }
}

const PARTITION_BUILDER_URL =
  'https://thelastoutpostworkshop.github.io/ESP32PartitionBuilder/';

const showUnusedAlert = computed(() => Boolean(unusedSummary.value));
const unusedReadable = computed(() => unusedSummary.value?.readable ?? '');
const unusedBytesDisplay = computed(() =>
  unusedSummary.value?.bytes != null ? unusedSummary.value.bytes.toLocaleString() : '',
);
const partitionCardTitle = computed(() => {
  const label = flashSizeLabel.value?.trim();
  return label ? t('partitions.cardTitleWithSize', { size: label }) : t('partitions.cardTitle');
});
const partitionCsvRows = computed(() =>
  formattedPartitions.value.filter(
    row => row.size > 0 && !row.isUnused && !isReservedPartition(row),
  ),
);
const totalUsedBytes = computed(() => partitionCsvRows.value.reduce((total, row) => total + row.size, 0));
const totalUsedDisplay = computed(() => formatBytes(totalUsedBytes.value) || `${totalUsedBytes.value} bytes`);
const totalFlashBytes = computed(() => {
  return partitionSegments.value.reduce((max, segment) => {
    const end = segment.offset + segment.size;
    return Math.max(max, end);
  }, 0);
});

const flashSizeMB = computed(() => {
  const bytes = totalFlashBytes.value;
  if (!bytes) {
    return 1;
  }
  const mb = bytes / (1024 * 1024);
  return Math.max(1, Math.round(mb));
});

const partitionBuilderUrl = computed(() => {
  const rows = partitionCsvRows.value;
  if (!rows.length) {
    return PARTITION_BUILDER_URL;
  }
  const csv = buildPartitionCsv(rows);
  console.debug('partition CSV:\n' + csv);
  const encoded = encodeCsvAsBase64(csv);
  return `${PARTITION_BUILDER_URL}?flash=${flashSizeMB.value}&partitions=base64:${encoded}`;
});
const emptySubtitle = computed(() =>
  connected.value ? t('partitions.empty.subtitleConnected') : t('partitions.empty.subtitle'),
);

onMounted(() => {
  logPartitionCsv(partitionCsvRows.value);
});

function logPartitionCsv(rows: FormattedPartitionRow[]) {
  if (!rows.length) {
    console.info('partition CSV: (no partition rows)');
    return;
  }
  console.info('partition CSV:\n' + buildPartitionCsv(rows));
}

</script>

<style scoped>
.partition-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.partition-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.partition-used {
  font-size: 0.85rem;
  color: color-mix(in srgb, var(--v-theme-on-surface) 56%, transparent);
}

.partitions-empty {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 260px;
}

.partitions-empty__card {
  border-radius: 18px;
  padding: 28px 32px;
  border: 1px dashed color-mix(in srgb, var(--v-theme-primary) 20%, transparent);
  background: color-mix(in srgb, var(--v-theme-surface) 94%, transparent);
  text-align: center;
  max-width: 420px;
}

.partitions-empty__card--disconnected {
  border-style: solid;
  border-color: color-mix(in srgb, var(--v-theme-error) 40%, transparent);
  background: color-mix(in srgb, var(--v-theme-error) 14%, var(--v-theme-surface) 92%);
}

.partitions-empty__body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
}

.partitions-empty__avatar {
  background: color-mix(in srgb, var(--v-theme-primary) 18%, transparent);
  color: color-mix(in srgb, var(--v-theme-primary) 80%, var(--v-theme-on-surface) 30%);
}

.partitions-empty__card--disconnected .partitions-empty__avatar {
  background: color-mix(in srgb, var(--v-theme-error) 26%, transparent);
  color: color-mix(in srgb, var(--v-theme-error) 85%, var(--v-theme-on-surface) 10%);
}

.partitions-empty__alert {
  max-width: 720px;
}

.partitions-empty__title {
  font-size: 1.02rem;
  font-weight: 600;
  color: color-mix(in srgb, var(--v-theme-on-surface) 92%, transparent);
}

.partitions-empty__subtitle {
  font-size: 0.92rem;
  color: color-mix(in srgb, var(--v-theme-on-surface) 65%, transparent);
}

.partitions-empty__detail {
  color: color-mix(in srgb, var(--v-theme-on-surface) 65%, transparent);
  font-family: monospace;
  font-size: 0.86rem;
  margin-top: 8px;
  overflow-wrap: anywhere;
}

.partition-map {
  display: flex;
  width: 100%;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--v-theme-on-surface) 12%, transparent);
  background: color-mix(in srgb, var(--v-theme-surface) 90%, transparent);
  flex-wrap: nowrap;
  min-height: 140px;
}

.partition-segment {
  position: relative;
  padding: 10px 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  gap: 6px;
  color: rgba(255, 255, 255, 0.95);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
  min-width: 0;
  box-sizing: border-box;
  border-left: 1px solid rgba(255, 255, 255, 0.4);
  flex: 0 0 auto;
}

.partition-segment[aria-pressed="true"], .partition-segment:focus-visible {
  outline: 3px solid white;
  outline-offset: -3px;
}
.partition-segment:not(:disabled):hover { filter: brightness(1.1); }
.partition-selected { background: rgba(var(--v-theme-primary), .16); }
.partition-selected td:first-child { box-shadow: inset 3px 0 rgb(var(--v-theme-primary)); }
.partition-mobile-meta { display: none; }

@container (max-width: 1040px) {
  .partition-view .v-table :is(td, th) { padding-inline: 6px; }
}
@container (max-width: 800px) {
  .partition-view .v-table :is(td, th):is(:nth-child(2), :nth-child(3), :nth-last-child(2), :nth-last-child(3)) { display: none; }
  .partition-mobile-meta { display: block; opacity: .8; }
  .partition-used, .partition-meta { display: none; }
  .partition-view .partition-map { min-height: 78px; }
  .partition-view .v-table .v-btn { padding-inline: 4px; min-width: 0; }
  .partition-view .v-table :deep(.v-btn__content) { white-space: normal; }
  .partition-view .v-table .v-btn:not(.v-btn--icon) { height: auto; min-height: 36px; }
  .partition-table-label { overflow-wrap: anywhere; gap: 4px; }
  .partition-color-pip { flex: 0 0 8px; height: 8px; }
  .partition-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
@container (max-width: 460px) {
  .partition-view .v-table { table-layout: fixed; font-size: .76rem; }
  .partition-view .v-table :deep(table) { table-layout: fixed; }
  .partition-view .v-table :is(td, th) { overflow-wrap: anywhere; padding-block: 6px; }
  .partition-view .v-table :deep(.v-btn__content) { font-size: .72rem; }
  .partition-mobile-meta { overflow-wrap: anywhere; }
}

.partition-segment:first-child {
  border-left: none;
}

.partition-segment--unused {
  color: rgba(255, 255, 255, 0.88);
  background-repeat: repeat;
  background-size: 28px 28px;
}

.partition-segment--unused .partition-meta {
  opacity: 0.8;
}

.partition-segment--reserved {
  color: rgba(255, 255, 255, 0.92);
}

.partition-segment--reserved .partition-meta {
  opacity: 0.85;
}

.partition-tooltip {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 180px;
}

.partition-tooltip__title {
  font-weight: 600;
  font-size: 0.85rem;
}

.partition-tooltip__line {
  font-size: 0.78rem;
  opacity: 0.85;
}

.partition-view {
  container-type: inline-size;
}

/* Keep offset and size visible beside the additional column in a narrow pane. */
@container (max-width: 660px) {
  .partition-view--detected .v-table th,
  .partition-view--detected .v-table td {
    padding-inline: 5px;
  }
}

.partition-table-row td {
  vertical-align: middle;
}

.partition-table-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.partition-color-pip {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.4);
  background-size: 18px 18px;
  background-repeat: repeat;
}

.partition-label {
  font-weight: 600;
  font-size: 0.9rem;
  text-align: center;
  display: block;
  width: 100%;
}

.partition-meta {
  font-size: 0.75rem;
  opacity: 0.85;
}

.partition-map:empty::before {
  content: 'No partitions detected.';
  padding: 16px;
  color: color-mix(in srgb, var(--v-theme-on-surface) 60%, transparent);
}

.unused-alert {
  margin-bottom: 8px;
}

.unused-alert a {
  color: inherit;
  text-decoration: underline;
}
</style>
