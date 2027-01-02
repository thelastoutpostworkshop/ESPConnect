<template>
  <div data-testid="firmware-preview">
    <div v-for="(row, index) in rows" :key="index" class="mb-3 pa-3 border rounded">
      <div class="d-flex flex-wrap align-center ga-3">
        <div class="flex-grow-1 text-break">
          <div class="font-weight-bold">
            <bdi>{{ row.name }}</bdi> · {{ formatBytes(row.length) }}
          </div>
          <div v-if="row.chip" :class="row.mismatch ? 'text-error' : 'text-success'">
            <v-icon size="small">{{ row.mismatch ? 'mdi-alert-outline' : 'mdi-check-circle-outline' }}</v-icon>
            {{ t(row.mismatch ? 'firmwareUx.mismatch' : 'firmwareUx.matches', { chip: row.chip }) }}
          </div>
          <div v-else class="text-medium-emphasis">
            {{ t(row.table?.length ? 'firmwareUx.table' : 'firmwareUx.unknown') }}
          </div>
          <div v-if="row.descriptor" class="d-flex flex-wrap ga-3 text-body-2">
            <span v-for="(value, key) in details(row.descriptor)" :key="key">
              <span class="text-medium-emphasis">{{ t('apps.details.' + key) }}</span> <bdi>{{ value || '—' }}</bdi>
            </span>
          </div>
        </div>
        <v-text-field v-if="batch" :model-value="row.offset" class="batch-offset" density="compact"
          :data-testid="'batch-offset-' + index" :label="t('flashFirmware.firmware.flashOffset')"
          hide-details :disabled="disabled" @update:model-value="value => emit('offset', index, value)" />
      </div>
      <div class="d-flex flex-wrap align-center ga-2 mt-1">
        <v-btn v-if="row.suggestion && !restoring && row.suggestion !== (batch ? row.offset : flashOffset)"
          variant="tonal" color="primary" size="small" :disabled="disabled" @click="emit('offset', index, row.suggestion)">
          {{ t('firmwareUx.suggest', { offset: row.suggestion }) }}
        </v-btn>
        <span v-if="ranges[index]" class="text-caption">
          {{ affectedFlash(partitions, ranges[index].offset, row.length).range }}
          · {{ affectedFlash(partitions, ranges[index].offset, row.length).names.join(', ') || t('flashUx.unmapped') }}
        </span>
      </div>
    </div>
    <v-alert v-if="issue" density="compact" variant="tonal" type="warning" class="mb-3">
      {{ t(issue === 'targetMismatch' ? 'flashFirmware.programming.targetMismatch' : 'firmwareUx.' + issue) }}
    </v-alert>
    <FlashImpactMap v-if="!issue && ranges.length" :capacity="capacity" :partitions="partitions"
      :writes="ranges" :ranges="eraseFirst && !batch ? [{ offset: 0, length: capacity }] : ranges" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FlashPartitionOption } from '../types/flash-firmware';
import { affectedFlash } from '../utils/flashFeedback';
import { fitsFlash, flashNumber } from '../utils/flashProgram';
import type { FirmwareRow } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';
import FlashImpactMap from './FlashImpactMap.vue';

const props = defineProps<{
  capacity: number;
  rows: FirmwareRow[];
  disabled: boolean;
  flashOffset: string;
  eraseFirst: boolean;
  restoring: boolean;
  partitions: FlashPartitionOption[];
  issue?: string;
}>();
const emit = defineEmits<{ offset: [index: number, value: string] }>();
const { t } = useI18n();
const batch = computed(() => props.rows.length > 1);
const ranges = computed(() => {
  const ranges = props.rows.map(row => ({ offset: flashNumber(batch.value ? row.offset : props.flashOffset), length: row.length }));
  return ranges.every(({ offset, length }) => fitsFlash(offset, length, props.capacity)) ? ranges : [];
});

function details(descriptor: NonNullable<FirmwareRow['descriptor']>) {
  const { version, projectName, date, time, idfVersion } = descriptor;
  return { project: projectName, version, built: [date, time].filter(Boolean).join(' '), core: idfVersion };
}
</script>

<style scoped>
.batch-offset { flex: 0 1 12rem; }
</style>
