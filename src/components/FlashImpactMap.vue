<template>
  <figure v-if="ranges.length" data-testid="flash-impact-map" class="mb-3">
    <figcaption class="text-subtitle-2 mb-2">{{ t('firmwareUx.impact') }}</figcaption>
    <div v-if="partitions.length" class="row">
      <span>{{ t('impactUx.current') }}</span>
      <div class="track" aria-hidden="true">
        <span v-for="p in partitions" :key="p.offset" :style="{ ...position(p.offset, p.size), backgroundColor: p.color ?? undefined }">
          <bdi>{{ p.baseLabel }}</bdi>
        </span>
      </div>
    </div>
    <div class="row">
      <span>{{ t('impactUx.after') }}</span>
      <div class="track" aria-hidden="true">
        <span v-for="p in partitions" :key="p.offset" class="preserved" :style="position(p.offset,p.size)" />
        <span v-for="(r,i) in ranges" :key="'a'+i" class="erased" :style="position(r.offset,r.length)" />
        <span v-for="(r,i) in writes" :key="'w'+i" class="replaced" :style="position(r.offset,r.length)" />
      </div>
    </div>
    <div class="d-flex justify-space-between text-caption text-medium-emphasis">
      <span>{{ hex(0) }}</span><span>{{ hex(capacity - 1) }}</span>
    </div>
    <div class="d-flex ga-3 flex-wrap text-caption mb-1">
      <span v-for="status in ['preserved','replaced','erased']" :key="status">
        <i :class="status" />{{ t('impactUx.' + status) }}
      </span>
    </div>
    <div v-for="group in groups" :key="group.status" class="summary text-body-2" :data-testid="'impact-' + group.status">
      <i :class="group.status" /><strong>{{ t('impactUx.' + group.status) }}</strong>
      · <bdi>{{ group.names.join(', ') }}</bdi>
    </div>
    <p class="text-caption text-medium-emphasis mt-1">{{ t('impactUx.note') }}</p>
  </figure>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FlashRange } from '../services/deviceBackend';
import type { FlashPartitionOption } from '../types/flash-firmware';
import { simulateFlash } from '../utils/simulateFlash';
import { hex } from '../utils/firmware';

const props = defineProps<{ capacity: number; ranges: FlashRange[]; writes?: FlashRange[]; partitions: FlashPartitionOption[] }>();
const { t } = useI18n();
const groups = computed(() => simulateFlash(props.partitions, props.ranges, props.writes ?? []));
function position(offset: number, length: number) {
  return { left: 100 * offset / props.capacity + '%', width: 100 * length / props.capacity + '%' };
}
</script>

<style scoped>
figure { margin: 0; overflow-wrap: anywhere; }
.row { display: grid; grid-template-columns: minmax(5em, 18%) 1fr; align-items: center; font-size: .8rem; gap: 8px; margin-block: 6px; }
.track { position: relative; overflow: hidden; height: 28px; border-radius: 5px; background: rgba(var(--v-theme-on-surface),.1); }
.track span { position: absolute; inset-block: 0; min-width: 1px; overflow: hidden; text-align: center; white-space: nowrap;
  line-height: 28px; color: white; text-shadow: 0 1px 3px #000; box-shadow: inset 1px 0 rgb(var(--v-theme-surface)); }
i { display: inline-block; width: 11px; height: 11px; border-radius: 3px; margin-inline-end: 6px; }
.preserved { background: #318457; }
.erased { background: repeating-linear-gradient(135deg, #be3540 0 5px, #ff999e 5px 7px); }
.replaced { background: #287fc8; }
.partial, .partialErase { background: #ed920c; }
</style>
