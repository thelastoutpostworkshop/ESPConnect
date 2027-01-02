<template>
  <section class="offline-tools" aria-labelledby="offline-title">
    <div class="offline-heading">
      <h2 id="offline-title">{{ t('homeUx.offline') }}</h2>
      <span><v-icon size="16" class="me-1" icon="mdi-lock-outline" />{{ t('homeUx.local') }}</span>
    </div>
    <div class="offline-cards">
      <v-dialog v-model="imageDialog" max-width="500" :persistent="busy">
        <template #activator="{ props }">
          <button v-bind="props" type="button" class="offline-card" :class="{ dragging }" :disabled="busy"
            data-testid="open-image" :aria-label="t('imageUx.open')" aria-describedby="image-description" @click="imageError = ''"
            @dragover.prevent="dragging = !busy && !!$event.dataTransfer?.types.includes('Files')"
            @dragleave="dragging = false" @drop.prevent="drop">
            <v-icon :icon="dragging ? 'mdi-file-download-outline' : 'mdi-file-find-outline'" size="27" />
            <span>
              <strong>{{ t('imageUx.open') }}</strong>
              <span id="image-description">{{ t('homeUx.image') }}</span>
            </span>
            <v-icon size="21" icon="mdi-chevron-right" />
          </button>
        </template>
        <v-card :title="t('imageUx.open')">
          <v-card-text>
            <p class="mb-4">{{ t('binaryUx.hint') }}</p>
            <p class="mb-4">{{ t('imageLab.formats') }}</p>
            <v-file-input multiple accept=".zip,.gz,.json,.csv,.bin,.img,.app,.littlefs,.spiffs,.fat,.fatfs,application/octet-stream" :label="t('imageUx.open')" variant="outlined"
              :disabled="busy" :loading="busy" data-testid="image-file" @update:model-value="select" />
            <v-alert v-if="imageError" type="error" variant="tonal">{{ t(imageError) }}</v-alert>
            <v-btn v-if="failed && imageError" class="mt-2" variant="tonal" @click="viewBytes">{{ t('hexUx.title') }}</v-btn>
            <ImageContents v-if="failed && imageError" compact :file="failed" :open-image="openBackup"
              @download="(name, data) => emit('download', name, data)" />
            <ImageRecovery v-if="failed && imageError" :file="failed" :open-image="openBackup"
              @download="(name, data) => emit('download', name, data)" />
            <v-dialog :model-value="!!raw" max-width="1100" @update:model-value="raw = undefined">
              <v-card :title="failed?.name">
                <v-card-text><ImageHex v-if="raw" :bytes="raw" :regions="[]" @download="(name, data) => emit('download', name, data)" /></v-card-text>
                <v-card-actions><v-btn @click="raw = undefined">{{ t('filesystem.preview.close') }}</v-btn></v-card-actions>
              </v-card>
            </v-dialog>
          </v-card-text>
          <v-card-actions><v-btn :disabled="busy" @click="imageDialog = false">{{ t('dialogs.cancel') }}</v-btn></v-card-actions>
        </v-card>
      </v-dialog>
      <CompareBackups :open-image="openBackup" @download="(name, bytes) => emit('download', name, bytes)">
        <template #activator="{ props }">
          <button v-bind="props" type="button" class="offline-card compare" :disabled="busy"
            data-testid="compare-backups" :aria-label="t('compareUx.compare')" aria-describedby="compare-description">
            <v-icon icon="mdi-file-compare" size="27" />
            <span>
              <strong>{{ t('compareUx.compare') }}</strong>
              <span id="compare-description">{{ t('imageLab.compare') }}</span>
            </span>
            <v-icon size="21" icon="mdi-chevron-right" />
          </button>
        </template>
      </CompareBackups>
    </div>
    <div class="d-flex justify-end mt-2">
      <v-btn :disabled="busy" variant="text" color="primary" prepend-icon="mdi-layers-outline" data-testid="build-image"
        @click="emit('build')">{{ t('builderUx.title') }}</v-btn>
    </div>
  </section>
</template>

<script setup lang="ts">
import ImageContents from './ImageContents.vue';
import ImageRecovery from './ImageRecovery.vue';
import ImageHex from './ImageHex.vue';
import { ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import CompareBackups from './CompareBackups.vue';

const { busy, openBackup, loadImage } = defineProps<{
  busy: boolean;
  openBackup: (file: File) => Promise<LocalImage>;
  loadImage: (files: File[]) => Promise<string | undefined>;
}>();
const { t } = useI18n();
const emit = defineEmits<{ build: []; download: [name: string, bytes: Uint8Array] }>();
const failed = shallowRef<File>();
const raw = shallowRef<Uint8Array>();
async function viewBytes() {
  const file = failed.value;
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (file === failed.value && imageDialog.value) raw.value = bytes;
}
const dragging = ref(false);
const imageDialog = ref(false);
const imageError = ref('');

async function select(input: File | File[] | null) {
  const files = Array.isArray(input) ? input : input ? [input] : [];
  imageError.value = '';
  failed.value = undefined;
  if (files.length && !busy) imageError.value = await loadImage(files) ?? '';
  if (imageError.value && files.length === 1 && files[0].size <= 64 * 1024 * 1024) failed.value = files[0];
}

function drop(event: DragEvent) {
  dragging.value = false;
  const files = event.dataTransfer?.files;
  if (busy || !files?.length) return;
  imageDialog.value = true;
  void select(Array.from(files));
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
@container (max-width: 570px) {
  .offline-heading { margin: 20px 2px 12px; gap: 4px 8px; }
  .offline-heading h2 { font-size: 1.125rem; }
  .offline-heading span { font-size: .8rem; }
  .offline-card { grid-template-columns: auto minmax(0, 1fr) auto; padding: 15px 12px; gap: 10px; overflow-wrap: anywhere; }
  .offline-card strong { font-size: 1rem; }
  .offline-card span span { font-size: .9rem; }
}
</style>
