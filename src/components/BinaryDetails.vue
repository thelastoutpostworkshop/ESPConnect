<template>
  <v-card variant="flat" class="border" rounded="lg" data-testid="binary-details">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <v-icon size="32" color="primary" :icon="binary.role === 'bootloader' ? 'mdi-chip' : 'mdi-file-code-outline'" />
      <div class="flex-grow-1">
        <h2 class="text-h6">{{ t('binaryUx.' + binary.role) }}</h2>
        <span class="text-body-2 text-medium-emphasis">
          {{ binary.target || t('apps.unknown') }} · {{ t('sessionLog.chipId', { chipId: binary.id }) }}
        </span>
      </div>
      <v-chip :color="statusColor" variant="tonal" data-testid="binary-integrity"
        :prepend-icon="binary.integrity === 'valid' ? 'mdi-check-circle-outline' : 'mdi-alert-outline'">
        {{ t('binaryUx.' + binary.integrity) }}
      </v-chip>
    </div>
    <v-divider />
    <v-card-text>
      <v-alert v-if="binary.role === 'generic'" class="mb-4" type="info" variant="tonal" density="compact">
        {{ t('binaryUx.ambiguous') }}
      </v-alert>
      <div v-if="binary.identity" class="d-flex flex-wrap align-center ga-2 mb-4">
        <v-chip color="primary" prepend-icon="mdi-tag-outline">{{ binary.identity.family }}</v-chip>
        <span class="text-body-2">{{ t('imageLab.' + binary.identity.source) }} · <bdi>{{ binary.identity.evidence }}</bdi></span>
      </div>
      <dl class="binary-fields">
        <div v-for="item in fields" :key="item.key">
          <dt class="text-caption text-medium-emphasis">{{ t(item.key) }}</dt>
          <dd class="font-weight-medium text-break"><bdi>{{ item.value || '—' }}</bdi></dd>
        </div>
      </dl>
      <v-sheet rounded="lg" class="mt-5 pa-3 text-body-2" color="surface-light">
        <div class="d-flex align-center flex-wrap ga-3">
          <span>{{ t('binaryUx.checksum') }} · {{ byteHex(binary.checksum) }}
            <strong>{{ t(binary.checksumOk ? 'binaryUx.match' : 'binaryUx.mismatch') }}</strong>
          </span>
          <span>SHA-256 · <strong>{{ t('binaryUx.' + digestStatus) }}</strong></span>
          <span v-if="!binary.paddingOk">{{ t('binaryUx.padding') }}</span>
        </div>
        <code v-if="binary.appendedDigest" class="digest d-block mt-1">{{ binary.appendedDigest }}</code>
        <p v-if="size > binary.imageBytes" class="mt-1">
          {{ t('binaryUx.trailing', { size: (size - binary.imageBytes).toLocaleString(locale) }) }}
        </p>
      </v-sheet>
      <h3 class="mt-5 mb-1 text-subtitle-1 font-weight-bold">{{ t('apps.details.segments') }} · {{ binary.count }}</h3>
      <v-alert v-if="issues.length" type="warning" variant="tonal" density="compact" class="my-3"
        data-testid="segment-warnings">
        <strong>{{ t('segmentUx.review') }}</strong>
        <ul class="ms-5">
          <li v-for="(issue, i) in issues" :key="i">
            {{ t('segmentUx.' + issue.kind, { index: issue.index, other: issue.other ?? '' }) }}
          </li>
        </ul>
      </v-alert>
      <div class="segment-map" role="group" :aria-label="t('apps.details.segments')">
        <v-tooltip v-for="(s, i) in rows" :key="s.offset" :text="describeSegment(s, i)" location="top">
          <template #activator="{ props: tip }">
            <button v-bind="tip" type="button" data-testid="segment-block"
              :aria-label="describeSegment(s, i)" :class="{ highlighted: highlight === i }"
              :style="{ flexGrow: s.length, background: colors[s.region] }"
              @focus="highlight = i" @blur="highlight = -1" @mouseenter="highlight = i" @mouseleave="highlight = -1"
              @click="emit('hex', s.offset)" />
          </template>
        </v-tooltip>
      </div>
      <dl class="memory-totals" data-testid="segment-totals" :aria-label="t('segmentUx.summary')">
        <div v-for="[region, bytes] in totals" :key="region">
          <dt><span class="dot" :style="{ background: colors[region] }" />{{ regionName(region) }}</dt>
          <dd>{{ bytes.toLocaleString(locale) }} B</dd>
        </div>
      </dl>
      <v-table density="compact" class="binary-segments">
        <thead>
          <tr>
            <th>#</th>
            <th>{{ t('segmentUx.memory') }}</th>
            <th>{{ t('segmentUx.method') }}</th>
            <th>{{ t('binaryUx.fileOffset') }}</th>
            <th>{{ t('binaryUx.address') }}</th>
            <th class="text-end">{{ t('partitions.table.size') }}</th>
            <th class="text-end">{{ t('segmentUx.extract') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(segment, i) in rows" :key="segment.offset" :class="{ 'entry-row': segment.entry, highlighted: highlight === i }"
            @mouseenter="highlight = i" @mouseleave="highlight = -1" @focusin="highlight = i" @focusout="highlight = -1">
            <td><span class="dot" :style="{ background: colors[segment.region] }" />{{ i }}</td>
            <td>
              <v-tooltip :text="t('segmentUx.' + segment.region)" location="top">
                <template #activator="{ props: tip }">
                  <v-chip v-bind="tip" tabindex="0" class="region-badge" :style="{ '--accent': colors[segment.region] }" size="small" variant="tonal" data-testid="segment-type">
                    {{ regionName(segment.region) }}
                  </v-chip>
                </template>
              </v-tooltip>
            </td>
            <td data-testid="segment-load" :data-label="t('segmentUx.method')">{{ t(loadMethod(segment.region)) }}</td>
            <td :data-label="t('binaryUx.fileOffset')"><v-btn size="small" variant="text" color="primary" data-testid="segment-jump" :title="t('hexUx.title')"
              @click="emit('hex', segment.offset)"><code>{{ hex(segment.offset) }}</code></v-btn></td>
            <td :data-label="t('binaryUx.address')">
              <code>{{ hex(segment.address) }}</code>
              <v-chip v-if="segment.entry" data-testid="segment-entry" color="primary" size="x-small"
                prepend-icon="mdi-flag" class="ms-2" :title="hex(binary.entry)">{{ t('apps.details.entry') }}</v-chip>
            </td>
            <td class="text-end">{{ segment.length.toLocaleString(locale) }} B</td>
            <td class="text-end">
              <v-btn icon="mdi-download-outline" variant="text" size="small" color="primary"
                :disabled="!segment.length" data-testid="segment-download" :title="t('segmentUx.extract')"
                :aria-label="t('segmentUx.extract') + ' #' + i" @click="emit('extract', i, segment.region)" />
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { EspBinary } from '../utils/espBinary';
import { segmentIssues, containsEntry, loadMethod, memoryTotals, segmentRegion, type Region } from '../utils/segmentMemory';
import { hex } from '../utils/firmware';

const emit = defineEmits<{ hex: [offset: number]; extract: [index: number, region: Region] }>();
const props = defineProps<{ binary: EspBinary; size: number }>();
const { t, locale } = useI18n();
const rows = computed(() => props.binary.segments.map(s => ({ ...s, region: segmentRegion(props.binary.id, s),
  entry: containsEntry(s, props.binary.entry) })));
const issues = computed(() => segmentIssues(props.binary.id, props.binary.segments));
const totals = computed(() => memoryTotals(rows.value));
const regionName = (r: Region) => r === 'unknown' ? t('apps.unknown') : r === 'padding' ? t('segmentUx.padding') : r.replace('_', ' ');
const highlight = ref(-1);
function describeSegment(s: typeof rows.value[number], index: number) {
  return [
    '#' + index, regionName(s.region), s.length.toLocaleString(locale.value) + ' B',
    t('binaryUx.address') + ' ' + hex(s.address), t('binaryUx.fileOffset') + ' ' + hex(s.offset),
    t('hexUx.title'),
  ].join(' · ');
}
const byteHex = (value: number) => '0x' + value.toString(16).toUpperCase().padStart(2, '0');
const colors: Record<Region, string> = {
  DROM: '#268bd2', DRAM: '#d08025', IRAM: '#209c71', IROM: '#9161d8',
  RTC_FAST: '#129dac', RTC_SLOW: '#b69a20', LP_RAM: '#b75791', PSRAM: '#a47a58',
  SRAM: '#1b968b', FLASH: '#6776db', unknown: '#808890', padding: '#989ca3',
};
const revision = (value: number) => 'v' + Math.floor(value / 100) + '.' + value % 100;
const statusColor = computed(() => ({ valid: 'success', invalid: 'error', unchecked: 'warning' })[props.binary.integrity]);
const digestStatus = computed(() => {
  const { sha256 } = props.binary;
  return sha256 === 'valid' ? 'match' : sha256 === 'invalid' ? 'mismatch' : sha256;
});
const fields = computed(() => {
  const b = props.binary;
  const list = [];
  if (b.role !== 'generic') {
    if (b.role === 'application') list.push({ key: 'apps.details.project', value: b.project });
    list.push({ key: 'apps.details.version', value: b.version }, { key: 'apps.details.built', value: b.built },
      { key: 'apps.details.core', value: b.idf });
  }
  list.push(
    { key: 'apps.details.entry', value: hex(b.entry) },
    { key: 'binaryUx.flashMode', value: b.mode },
    { key: 'binaryUx.frequency', value: b.frequency ? b.frequency + ' MHz' : '' },
    { key: 'binaryUx.flashSize', value: b.sizeMiB ? b.sizeMiB + ' MiB' : '' },
  );
  if (b.minRevision || b.maxRevision) list.push({ key: 'deviceInfo.facts.labels.revision',
    value: revision(b.minRevision) + (b.maxRevision && b.maxRevision !== 65535 ? ' – ' + revision(b.maxRevision) : '+') });
  return list;
});
</script>

<style scoped>
.segment-map { display: flex; gap: 2px; height: 26px; border-radius: 5px; overflow: hidden; margin-block: 12px; }
.region-badge { color: color-mix(in srgb, var(--accent) 58%, rgb(var(--v-theme-on-surface))); font-weight: 600; }
.segment-map button { appearance: none; padding: 0; border: 0; min-width: 10px; flex-basis: 0; cursor: pointer; }
.segment-map button:is(.highlighted, :focus-visible) { outline: 2px solid currentColor; outline-offset: -2px; }
.binary-segments tr.highlighted { background-color: rgba(var(--v-theme-primary), .13); }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: 6px; }
.memory-totals { display: flex; gap: 6px 20px; flex-wrap: wrap; margin: 0 0 16px; font-size: .8rem; }
.memory-totals div { display: flex; align-items: baseline; gap: 6px; }
.memory-totals dt { font-weight: 600; }
.memory-totals dd { margin: 0; font-variant-numeric: tabular-nums; opacity: .8; }
.binary-fields {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px 16px;
}
.binary-fields dd { margin: 0; }
.digest { overflow-wrap: anywhere; user-select: all; }
.entry-row { background: rgba(var(--v-theme-primary), .07); }
.entry-row td:first-child { box-shadow: inset 3px 0 rgb(var(--v-theme-primary)); }
.binary-segments { font-variant-numeric: tabular-nums; }
.binary-segments :deep(td) { white-space: nowrap; }
@media (max-width: 960px) {
  .binary-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 800px) {
  .binary-segments :deep(thead) { display: none; }
  .binary-segments :deep(:is(table, tbody)) { display: block; }
  .binary-segments :deep(tbody tr) {
    display: grid; grid-template-columns: auto 1fr auto auto; align-items: center;
    border-bottom: 1px solid rgba(var(--v-border-color),var(--v-border-opacity)); padding-block: 6px;
  }
  .binary-segments :deep(tbody td) { height: auto; border: none !important; padding-inline: 4px !important; }
  .binary-segments :deep(td[data-label]) { grid-column: 1 / -1; display: flex; align-items: center; flex-wrap: wrap; }
  .binary-segments :deep(td[data-label]::before) { content: attr(data-label); opacity: .75; margin-inline-end: auto; }
  .binary-segments :deep(td:nth-child(6)) { grid-area: 1 / 3; }
  .binary-segments :deep(td:last-child) { grid-area: 1 / 4; }
}
@media (max-width: 600px) {
  .binary-segments :deep(:is(th, td)) {
    padding-inline: 4px !important;
    font-size: 0.775rem;
  }
}
</style>
