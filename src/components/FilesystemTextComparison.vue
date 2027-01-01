<template>
  <v-chip size="small" class="my-2" color="info" role="status">
    {{ comparison.difference === null ? t('editorUx.identical')
      : t('editorUx.difference', { offset: '0x' + comparison.difference.toString(16).toUpperCase() }) }}
  </v-chip>
  <div class="comparison">
    <div v-for="(side, index) in comparison.sides" :key="index">
      <strong>{{ index ? right : left }}</strong> · {{ t('filesystem.inspection.bytes', { count: side.size.toLocaleString(locale) }) }}
      <pre v-if="side.prefix !== undefined" dir="auto" tabindex="0">{{ side.prefix }}<mark v-if="side.changed">{{ side.changed }}</mark>{{ side.suffix }}</pre>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { compareFiles } from '../utils/textComparison';

const props = defineProps<{ before: Uint8Array; after: Uint8Array; left: string; right: string }>();
const { t, locale } = useI18n();
const comparison = computed(() => compareFiles(props.before, props.after));
</script>

<style scoped>
.comparison {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr));
  gap: 12px;
}
.comparison pre {
  font: .9rem/1.5 ui-monospace, monospace;
  tab-size: 2;
  margin-top: 6px;
  padding: 12px;
  border: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
  max-height: 42vh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
mark {
  background: rgba(var(--v-theme-warning), .23);
  color: inherit;
}
.comparison > :last-child mark { background: rgba(var(--v-theme-success), .23); }
</style>
