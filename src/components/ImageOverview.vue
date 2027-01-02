<template>
  <v-card variant="outlined" class="overview mb-3" rounded="lg" data-testid="image-overview">
    <div class="d-flex align-center flex-wrap ga-2">
      <v-icon icon="mdi-file-chart-outline" color="primary" />
      <h2 class="text-subtitle-1 font-weight-bold">{{ t('overviewUx.title') }}</h2>
      <v-chip size="small" color="primary">{{ t(kind) }}</v-chip>
      <v-spacer />
      <span class="text-body-2">{{ formatBytes(image.flashBytes) }}</span>
    </div>
    <v-progress-linear v-if="loading" indeterminate class="mt-2" />
    <dl v-if="fields.length" class="facts">
      <div v-for="([name, value],i) in fields" :key="i">
        <dt class="text-caption text-medium-emphasis">{{ t(name) }}</dt>
        <dd class="text-body-2 font-weight-medium"><bdi>{{ value }}</bdi></dd>
      </div>
    </dl>
    <div class="d-flex flex-wrap align-center ga-1 mt-2">
      <v-btn v-for="format in formats" :key="format" size="small" color="primary" variant="tonal"
        :disabled="busy" prepend-icon="mdi-folder-open-outline" @click="emit('visit',format)">
        {{ t('boardUx.open') }} · {{ names[format] }}
      </v-btn>
      <v-btn v-if="image.kind === 'backup'" size="small" variant="text" prepend-icon="mdi-heart-pulse-outline"
        @click="emit('visit','health')">{{ t('imageLab.health') }}</v-btn>
      <slot />
      <v-btn v-if="image.kind !== 'bundle'" size="small" variant="text" prepend-icon="mdi-file-export-outline"
        data-testid="overview-exports" @click="emit('visit','exports')">{{ t('exportUx.title') }}</v-btn>
    </div>
  </v-card>
</template>

<script setup lang="ts">
import { computed, shallowRef, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import { formatBytes } from '../utils/formatBytes';
import { imageHealth } from '../utils/imageHealth';

const { t } = useI18n();
const props = defineProps<{ image: LocalImage; busy: boolean }>();
const emit = defineEmits<{ visit: [tab: string] }>();
const kind = computed(() => props.image.kind === 'executable' ? 'binaryUx.' + props.image.binary.role : ({
  table: 'navigation.partitions', ota: 'imageLab.ota', bundle: 'imageLab.components',
  nvs: 'navigation.nvs', filesystem: 'binaryUx.volume', backup: 'overviewUx.backup',
})[props.image.kind]);
const names = { spiffs: 'SPIFFS', littlefs: 'LittleFS', fatfs: 'FATFS' };
const formats = computed(() => {
  const image = props.image;
  if (image.kind === 'filesystem') return [image.format];
  if (image.kind !== 'backup') return [];
  return (Object.keys(names) as (keyof typeof names)[]).filter(f => image.table.entries.some(p =>
    p.detectedFilesystem === f && !p.encrypted && p.offset + p.size <= image.bytes.length &&
    image.reader.canReadFilesystem(p.offset, f)));
});
const health = shallowRef<Awaited<ReturnType<typeof imageHealth>>>();
const loading = ref(false);
watch(() => props.image, async image => {
  health.value = undefined;
  loading.value = image.kind === 'backup';
  if (image.kind !== 'backup') return;
  try {
    const result = await imageHealth(image);
    if (props.image === image) health.value = result;
  } catch { /* Summary data remains unknown if the snapshot has closed. */ }
  finally { if (props.image === image) loading.value = false; }
}, { immediate: true });

const fields = computed(() => {
  const image = props.image;
  const h = health.value;
  const expected = h?.apps.find(row => row.p === h.expected);
  const b = image.kind === 'executable' ? image.binary : expected?.binary;
  const rows: [string, string | number][] = [];
  const add = (key: string, value?: string | number | null) => {
    if (value !== undefined && value !== null && value !== '') rows.push([key, value]);
  };
  if (image.kind === 'backup' || b) {
    add('compareUx.target', h?.conflict ? t('imageLab.conflict') : b?.target || h?.loader?.target ||
      (image.kind === 'backup' && image.boot?.target) || t('apps.unknown'));
    add('imageLab.descriptor', [b?.project, b?.version].filter(Boolean).join(' '));
    if (b?.sizeMiB) add('binaryUx.flashSize', formatBytes(b.sizeMiB * 1048576));
    if (image.kind === 'backup') {
      add('imageLab.expected', h?.expected?.label || t('apps.unknown'));
      add('overviewUx.appCheck', t(expected?.status ?? 'binaryUx.unchecked'));
      if (expected && b?.integrity === 'valid' && b.role === 'application') {
        add('overviewUx.room', formatBytes(expected.p.size - b.imageBytes) ?? '0 B');
      }
      add('navigation.partitions', image.table.entries.length);
    } else if (b) add('compatUx.integrity', t('binaryUx.' + b.integrity));
  }
  if (image.kind === 'table') add('navigation.partitions', image.entries.length);
  if (image.kind === 'bundle') add('imageLab.components', image.parts.length);
  if (image.kind === 'nvs') add('overviewUx.keys', image.nvsKeys?.length ?? t('apps.unknown'));
  if (image.kind === 'ota') image.records.forEach((record,i) => rows.push(['imageLab.ota', '#' + (i+1) + ' · ' + record.state + ' · CRC32 ' + record.checksum]));
  if (formats.value.length) add('overviewUx.volumes', formats.value.map(f => names[f]).join(' · '));
  return rows;
});
</script>

<style scoped>
.overview { padding: 14px 16px; overflow-wrap: anywhere; }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: 10px 16px; margin: 12px 0; }
.overview :deep(.v-btn) { max-width: 100%; height: auto; min-height: 36px; }
.overview :deep(.v-btn__content) { white-space: normal; }
</style>
