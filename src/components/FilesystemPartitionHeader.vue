<template>
  <div class="partition-header">
    <div class="partition-controls">
      <h2>
        {{ heading }}
        <template v-if="partitions.length === 1">
          <span class="text-medium-emphasis"> · </span>
          <span data-testid="partition-name" :title="description(partitions[0])">{{ partitions[0].label }}</span>
          <span v-if="dirty" class="dirty-dot" data-testid="partition-dirty" role="img" :aria-label="t('filesystem.unsavedChanges')" />
        </template>
      </h2>
      <slot />
    </div>
    <div v-if="partitions.length > 1" ref="row" class="partition-row">
      <v-tabs :model-value="selectedId" mandatory :aria-label="heading" color="primary" height="38"
        show-arrows="never" @update:model-value="select">
        <v-tab v-for="part in visible" :key="part.id" :value="part.id" :disabled="disabled"
          data-testid="partition-tab" class="partition-tab" :aria-label="tabLabel(part)">
          <v-tooltip activator="parent" location="bottom" :text="description(part)" />
          <v-icon v-if="part.id === selectedId" size="16" class="me-1" icon="mdi-check" />
          <span class="text-truncate">{{ part.label }}</span>
          <span v-if="part.id === selectedId && dirty" class="dirty-dot" data-testid="partition-dirty" />
        </v-tab>
      </v-tabs>
      <v-menu v-if="overflow.length" location="bottom end" max-height="340">
        <template #activator="{ props: menu }">
          <v-btn v-bind="menu" class="more" data-testid="partition-more" variant="tonal" :disabled="disabled">
            {{ more(overflow.length) }}<v-icon size="16">mdi-chevron-down</v-icon>
          </v-btn>
        </template>
        <v-list density="compact">
          <v-list-item v-for="part in overflow" :key="part.id" data-testid="partition-option"
            :title="part.label" :subtitle="description(part)" @click="select(part.id)" />
        </v-list>
      </v-menu>
      <!-- Measure labels independently of the visible set, including after font or locale changes. -->
      <div class="measure" aria-hidden="true">
        <span v-for="part in partitions" :key="part.id" ref="labels" :data-label="part.label" />
        <span ref="moreLabel" :data-label="more(partitions.length - 1)" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FilesystemPartitionOption, PartitionId } from '../types/filesystem';

const props = defineProps<{
  fs: string;
  partitions: FilesystemPartitionOption[];
  selectedId: PartitionId | null;
  disabled: boolean;
  dirty: boolean;
  compact?: boolean;
}>();
const emit = defineEmits<{ select: [id: PartitionId] }>();
const { t } = useI18n();
const heading = computed(() => props.partitions.length > 1
  ? t('filesUx.partitions', { fs: props.fs, count: props.partitions.length })
  : props.compact ? props.fs : t('filesystem.partitionTitle', { fs: props.fs }));
const more = (count: number) => t('filesUx.morePartitions', { count });

function description(part: FilesystemPartitionOption) {
  const format = part.fatBits ? t('filesystem.inspection.fatFormat', { bits: part.fatBits })
    : part.diskVersion ? t('filesystem.versionLabel', { version: part.diskVersion }) : props.fs;
  return [format, part.sizeText, '0x' + part.offset.toString(16).toUpperCase()].filter(Boolean).join(' · ');
}

function tabLabel(part: FilesystemPartitionOption) {
  return part.id === props.selectedId && props.dirty ? part.label + ' · ' + t('filesystem.unsavedChanges') : part.label;
}

function select(id: unknown) {
  if (!props.disabled && id !== props.selectedId && (typeof id === 'number' || typeof id === 'string')
    && props.partitions.some(part => part.id === id)) emit('select', id);
}

const row = useTemplateRef('row');
const labels = useTemplateRef('labels');
const moreLabel = useTemplateRef('moreLabel');
const widths = shallowRef({ available: 0, more: 0, labels: new Map<string, number>() });
watch([row, moreLabel, labels, () => props.partitions], ([container, more, items], _, onCleanup) => {
  if (!container || !more || !items) return;
  const observer = new ResizeObserver(() => {
    if (!container.clientWidth) return;
    widths.value = {
      available: container.clientWidth,
      more: more.offsetWidth + 40, // padding, chevron and gap
      labels: new Map(items.map(el => [el.dataset.label!, Math.ceil(el.getBoundingClientRect().width)])),
    };
  });
  for (const el of [container, more, ...items]) observer.observe(el);
  onCleanup(() => observer.disconnect());
}, { flush: 'post' });

// Keep the active partition in the row even when it was chosen from the overflow menu.
const visible = computed(() => {
  const { available, more, labels } = widths.value;
  const parts = props.partitions;
  const active = parts.find(p => p.id === props.selectedId) ?? parts[0];
  const width = (p: FilesystemPartitionOption) => Math.max(72, (labels.get(p.label) ?? 0) + 24
    + (p === active ? 20 + (props.dirty ? 14 : 0) : 0));
  if (!available || parts.reduce((sum, p) => sum + width(p), 0) <= available) return parts;
  let room = available - more - width(active);
  return parts.filter(p => {
    if (p === active) return true;
    if (width(p) > room) return false;
    room -= width(p);
    return true;
  });
});
const overflow = computed(() => props.partitions.filter(part => !visible.value.includes(part)));
</script>

<style scoped>
.partition-header { container-type: inline-size; }
.partition-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
h2 { margin: 0; margin-inline-end: auto; font-size: 1.25rem; line-height: 1.35; font-weight: 500; overflow-wrap: anywhere; }
.partition-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.partition-row .v-tabs { min-width: 0; flex: 1 1 auto; }
.partition-row :deep(.v-slide-group__content) { min-width: 0; flex: 1 1 100%; }
.partition-tab, .more, .measure { font-size: .875rem; font-weight: 500; letter-spacing: normal; text-transform: none; }
.partition-row .partition-tab { min-width: min(72px, 100%); max-width: 100%; padding-inline: 12px; }
.partition-tab :deep(.v-btn__content) { min-width: 0; max-width: 100%; }
.partition-tab[aria-selected="true"] { background: rgba(var(--v-theme-primary), .10); border-radius: 5px 5px 0 0; }
.dirty-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-inline-start: 6px;
  flex-shrink: 0;
  border-radius: 50%;
  background: rgb(var(--v-theme-warning));
}
.more { padding-inline: 10px; flex-shrink: 0; }
.measure { position: absolute; width: 100%; height: 0; overflow: hidden; display: flex; white-space: pre; }
.measure span { flex: none; }
.measure span::before { content: attr(data-label); }
@container (max-width: 740px) {
  .partition-controls { gap: 4px; }
  .partition-controls :slotted(.v-btn) { min-width: 36px; padding-inline: 4px; }
  h2 { font-size: 1rem; flex: 1 1 140px; }
}
</style>
