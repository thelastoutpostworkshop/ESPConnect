<template>
  <v-card variant="outlined" rounded="lg" data-testid="image-inventory">
    <v-card-text>
      <h2 class="text-h6 mb-3">{{ t(title) }}</h2>
      <template v-if="image.kind === 'table'">
        <div class="layout">
          <button v-for="p in image.entries" :key="p.offset" type="button" :title="p.label"
            :aria-label="p.label" :class="{ chosen: chosen === p.offset }"
            :style="{ left: p.offset / end * 100 + '%', width: p.size / end * 100 + '%', backgroundColor: p.type === 0 ? '#378656' : '#1565c0' }"
            @click="chosen = p.offset">{{ p.label }}</button>
        </div>
        <v-table density="comfortable">
          <thead><tr><th v-for="col in ['label','type','subtype','offset','size']" :key="col">{{ t('partitions.table.' + col) }}</th></tr></thead>
          <tbody><tr v-for="p in image.entries" :key="p.offset" :class="{ 'bg-primary': chosen === p.offset }">
            <td><button type="button" @click="chosen = p.offset"><bdi>{{ p.label }}</bdi></button></td>
            <td>{{ hex(p.type) }}</td><td>{{ hex(p.subtype) }}</td><td>{{ hex(p.offset) }}</td><td>{{ formatBytes(p.size) }}</td>
          </tr></tbody>
        </v-table>
      </template>
      <template v-else-if="image.kind === 'ota'">
        <p v-for="(record,i) in image.records" :key="i" class="my-2">
          {{ hex(i * 4096) }} · {{ record.state }} · {{ record.sequence === 0xffffffff ? '—' : record.sequence }}
          · CRC32 {{ record.checksum }}
        </p>
        <p>{{ t('imageLab.otaHint') }}</p>
      </template>
      <template v-else-if="image.kind === 'bundle'">
        <div v-for="part in image.parts" :key="part.file.name + part.offset" class="d-flex flex-wrap align-center ga-3 py-3 border-b">
          <code>{{ part.offset == null ? '—' : hex(part.offset) }}</code>
          <bdi class="text-break">{{ part.file.name }}</bdi>
          <v-spacer />{{ part.file.size ? formatBytes(part.file.size) : t('imageLab.missing') }}
          <v-btn v-if="part.file.size" variant="tonal" size="small" @click="emit('download',part.file)">{{ t('partitions.create.download') }}</v-btn>
        </div>
      </template>
      <v-btn v-else-if="image.kind === 'nvs'" color="primary" @click="emit('nvs')">{{ t('boardUx.nvs') }}</v-btn>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import { hex } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';

const { image } = defineProps<{ image: LocalImage }>();
const emit = defineEmits<{ download: [file: File]; nvs: [] }>();
const { t } = useI18n();
const title = computed(() => image.kind === 'table' ? 'navigation.partitions' : image.kind === 'nvs'
  ? 'navigation.nvs' : image.kind === 'ota' ? 'imageLab.ota' : 'imageLab.components');
const chosen = ref<number>();
const end = computed(() => image.kind === 'table' ? Math.max(...image.entries.map(p => p.offset + p.size)) : 1);
</script>

<style scoped>
.layout { position: relative; height: 70px; overflow: hidden; border-radius: 8px; background: rgba(var(--v-theme-on-surface), .08); }
.layout button { position: absolute; height: 100%; overflow: hidden; border-inline-end: 1px solid white; color: white; white-space: nowrap; }
.layout button.chosen { box-shadow: inset 0 0 0 4px #ffb200; }
</style>
