<template>
  <figure v-if="ranges.length" data-testid="flash-impact-map" class="mb-3">
    <figcaption class="text-caption font-weight-medium mb-1">
      {{ t('firmwareUx.impact') }}
    </figcaption>
    <div class="impact-track" aria-hidden="true">
      <span v-for="part in partitions" :key="part.offset" class="partition"
        :style="{ ...position(part.offset, part.size), backgroundColor: part.color ?? undefined }" />
      <span v-for="(range, index) in ranges" :key="index" class="change"
        :style="position(range.offset, range.length)" />
    </div>
    <div class="d-flex justify-space-between text-caption text-medium-emphasis">
      <span>{{ hex(0) }}</span>
      <span>{{ hex(capacity - 1) }}</span>
    </div>
  </figure>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { FlashRange } from '../services/deviceBackend';
import type { FlashPartitionOption } from '../types/flash-firmware';
import { hex } from '../utils/firmware';

const props = defineProps<{ capacity: number; ranges: FlashRange[]; partitions: FlashPartitionOption[] }>();
const { t } = useI18n();

function position(offset: number, length: number) {
  return { left: 'min(' + (100 * offset / props.capacity) + '%, calc(100% - 3px))', width: (100 * length / props.capacity) + '%' };
}
</script>

<style scoped>
figure { margin: 0; }
.impact-track {
  position: relative;
  overflow: hidden;
  height: 24px;
  border-radius: 5px;
  background: rgba(var(--v-theme-on-surface), .1);
}
.impact-track span {
  position: absolute;
  inset-block: 0;
}
.partition {
  opacity: .5;
  border-right: 1px solid rgb(var(--v-theme-surface));
}
.change {
  min-width: 3px;
  background: repeating-linear-gradient(135deg, rgb(var(--v-theme-error)) 0 5px, #fff 5px 7px);
  border: 1px solid rgb(var(--v-theme-error));
}
</style>
