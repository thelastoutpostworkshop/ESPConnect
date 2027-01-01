<template>
  <section class="offline-tools" aria-labelledby="offline-title">
    <div class="offline-heading">
      <h2 id="offline-title">{{ t('homeUx.offline') }}</h2>
      <span><v-icon size="16" class="me-1" icon="mdi-lock-outline" />{{ t('homeUx.local') }}</span>
    </div>
    <div class="offline-cards">
      <button type="button" class="offline-card" :class="{ dragging }" :disabled="busy"
        data-testid="open-image" :aria-label="t('imageUx.open')" aria-describedby="image-description" @click="emit('open')"
        @dragover.prevent="dragging = !busy && !!$event.dataTransfer?.types.includes('Files')"
        @dragleave="dragging = false" @drop.prevent="drop">
        <v-icon :icon="dragging ? 'mdi-file-download-outline' : 'mdi-file-find-outline'" size="27" />
        <span>
          <strong>{{ t('imageUx.open') }}</strong>
          <span id="image-description">{{ t('homeUx.image') }}</span>
        </span>
        <v-icon size="21" icon="mdi-chevron-right" />
      </button>
      <CompareBackups :open-image="openBackup">
        <template #activator="{ props }">
          <button v-bind="props" type="button" class="offline-card compare" :disabled="busy"
            data-testid="compare-backups" :aria-label="t('labUx.compare')" aria-describedby="compare-description">
            <v-icon icon="mdi-file-compare" size="27" />
            <span>
              <strong>{{ t('labUx.compare') }}</strong>
              <span id="compare-description">{{ t('homeUx.compare') }}</span>
            </span>
            <v-icon size="21" icon="mdi-chevron-right" />
          </button>
        </template>
      </CompareBackups>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { OfflineImage } from '../services/deviceBackend';
import CompareBackups from './CompareBackups.vue';

const { busy, openBackup } = defineProps<{ busy: boolean; openBackup: (file: File) => Promise<OfflineImage> }>();
const emit = defineEmits<{ open: [files?: FileList] }>();
const { t } = useI18n();
const dragging = ref(false);

function drop(event: DragEvent) {
  dragging.value = false;
  if (!busy && event.dataTransfer?.files.length) emit('open', event.dataTransfer.files);
}
</script>

<style scoped>
.offline-tools {
  --accent: #73bbff;
  --teal: #66dccb;
  --muted: rgba(var(--v-theme-on-surface), .78);
}
.v-theme--light .offline-tools { --accent: #095eab; --teal: #007a6b; }
.offline-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  margin: 26px 2px 14px;
}
.offline-heading h2 { margin: 0; font-size: 1.3rem; line-height: 1.35; letter-spacing: -.01em; }
.offline-heading span { color: var(--muted); font-size: .875rem; }
.offline-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.offline-card {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: start;
  gap: 16px;
  padding: 23px 20px;
  text-align: start;
  background: rgba(var(--v-theme-on-surface), .035);
  border: 1px solid rgba(var(--v-theme-on-surface), .14);
  border-radius: 10px;
}
.offline-card > * { pointer-events: none; }
.offline-card strong { display: block; font-size: 1.1rem; margin-bottom: 5px; }
.offline-card span span { display: block; max-width: 41ch; color: var(--muted); font-size: .95rem; line-height: 1.5; }
.offline-card .v-icon:first-child { color: var(--accent); }
.compare .v-icon:first-child { color: var(--teal); }
.offline-card .v-icon:last-child { align-self: center; color: var(--muted); }
.offline-card:disabled { opacity: .55; }
.offline-card:enabled:is(:hover, :focus-visible, .dragging) {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.offline-card:is(:focus-visible, .dragging) { outline: 2px solid var(--accent); outline-offset: 2px; }
.offline-card.dragging { border-style: dashed; }
@container (max-width: 720px) {
  .offline-cards { grid-template-columns: 1fr; gap: 12px; }
  .offline-card { padding: 16px; gap: 12px; }
}
</style>
