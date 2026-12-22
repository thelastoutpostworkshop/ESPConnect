<template>
  <v-dialog :model-value="true" max-width="560" :persistent="saving" @update:model-value="open => !open && close()">
    <v-card>
      <v-card-title class="text-h6">
        <v-icon start>mdi-folder-plus-outline</v-icon>{{ t('partitions.create.title') }}
      </v-card-title>
      <v-card-text>
        <div class="mb-4 text-body-2">{{ name }} · {{ address }} · {{ formatBytes(entry.size) }}</div>
        <v-select :model-value="choice" :items="formats" :label="t('partitions.create.format')"
          density="comfortable" variant="outlined" hide-details :disabled="!creator || saving || preparing"
          :loading="!creator && !error || preparing" @update:model-value="prepare" />
        <template v-if="saving">
          <div class="my-3 text-body-2" aria-live="polite">{{ progressText }}</div>
          <v-progress-linear :model-value="percent" color="primary" />
        </template>
        <template v-else-if="creator">
          <div v-if="image?.detected.fatBits" class="mt-2 text-caption">
            {{ t('filesystem.inspection.sectorSize') }} · {{ t('filesystem.inspection.bytes', { count: 512 }) }}
          </div>
          <div class="mt-3 text-body-2">{{ t('partitions.create.incompatible') }}</div>
          <div class="mt-2 text-body-2 text-medium-emphasis" v-if="!creator.writable || !backedUp">
            {{ t(creator.writable ? 'partitions.create.local' : 'partitions.create.readOnly') }}
          </div>
        </template>
        <v-alert v-if="error" class="mt-3" density="compact" variant="tonal" type="error">{{ error }}</v-alert>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <v-btn variant="text" :disabled="saving" @click="close">{{ t('filesystem.preview.close') }}</v-btn>
        <v-spacer />
        <v-btn color="primary" :disabled="!image || saving" @click="downloadImage">
          {{ t('partitions.create.download') }}
        </v-btn>
        <template v-if="creator?.writable">
          <v-btn color="primary" :disabled="saving" :prepend-icon="backedUp ? 'mdi-check' : undefined" @click="backup">
            {{ t('filesystem.controls.backup') }}
          </v-btn>
          <v-btn color="primary" variant="tonal" :disabled="blocked || !backedUp || !image?.save || saving" @click="save">
            {{ t('filesystem.controls.save') }}
          </v-btn>
        </template>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { FilesystemCreator, FilesystemImage, InspectionReader, NewFilesystemFormat } from '../services/deviceBackend';
import type { PartitionTableEntry } from '../types/partitions';
import { connectionLabel } from '../utils/connectionLabel';
import { formatBytes } from '../utils/formatBytes';

const props = defineProps<{
  reader: InspectionReader;
  entry: PartitionTableEntry;
  baud: number | null;
  blocked: boolean;
  download: (name: string, bytes: Uint8Array) => void;
  confirm: (options: { title: string; message: string; destructive: boolean; confirmText: string }) => Promise<boolean>;
}>();
const emit = defineEmits<{
  close: [];
  saving: [active: boolean];
  saved: [image: FilesystemImage];
  changed: [];
  failed: [];
}>();
const { t } = useI18n();
const address = '0x' + props.entry.offset.toString(16).toUpperCase();
const name = computed(() => props.entry.label || t('partitions.unnamed'));
const creator = shallowRef<FilesystemCreator>();
const image = shallowRef<FilesystemImage>();
const choice = ref<NewFilesystemFormat>();
const preparing = ref(false);
const backedUp = ref(false);
const saving = ref(false);
const percent = ref(0);
const progressText = ref('');
const error = ref('');
let active = true;
onBeforeUnmount(() => { active = false; });

const formats = computed(() => (creator.value?.formats ?? []).map(value => ({
  value,
  title: value === 'littlefs20' || value === 'littlefs21'
    ? t('filesystem.versionLabel', { version: value === 'littlefs20' ? '2.0' : '2.1' })
    : value === 'spiffs' ? 'SPIFFS' : t('partitions.create.raw', { fat: value.toUpperCase() }),
})));

onMounted(async () => {
  try {
    creator.value = await props.reader.filesystemCreator(props.entry.offset);
    backedUp.value = creator.value.backedUp;
    if (!creator.value.formats.length) error.value = t('partitions.create.failed');
  } catch {
    error.value = t('partitions.create.failed');
  }
});

function close() {
  if (!saving.value) emit('close');
}

async function prepare(kind: NewFilesystemFormat) {
  if (preparing.value || saving.value || !creator.value) return;
  choice.value = kind;
  image.value = undefined;
  preparing.value = true;
  error.value = '';
  try {
    image.value = await creator.value.prepare(kind);
  } catch {
    error.value = t('partitions.create.failed');
  } finally {
    preparing.value = false;
  }
}

function downloadImage() {
  if (!image.value || !choice.value || saving.value) return;
  try {
    props.download(choice.value + '_' + address.toLowerCase() + '.bin', image.value.download());
    error.value = '';
  } catch {
    error.value = t('filesystem.inspection.downloadFailed');
  }
}

function backup() {
  if (!creator.value?.writable || saving.value) return;
  try {
    creator.value.backup(bytes => props.download('erased_' + address.toLowerCase() + '.bin', bytes));
    backedUp.value = true;
    error.value = '';
  } catch {
    error.value = t('filesystem.inspection.downloadFailed');
  }
}

async function save() {
  const draft = image.value;
  if (!draft?.save || !backedUp.value || props.blocked || saving.value) return;
  const confirmed = await props.confirm({
    title: t('partitions.create.title'),
    message: t('partitions.create.confirm', {
      format: formats.value.find(option => option.value === choice.value)?.title,
      name: name.value, offset: address, count: draft.changedSectors,
    }),
    destructive: true, confirmText: t('dialogs.confirm'),
  });
  if (!confirmed || !active || props.blocked || saving.value || draft !== image.value) return;
  const link = connectionLabel(props.baud);
  saving.value = true;
  emit('saving', true);
  progressText.value = t('filesystem.edit.check') + ' · ' + link;
  try {
    const result = await draft.save((phase, done, total) => {
      const check = phase === 'check';
      percent.value = (check ? 0 : 50) + Math.floor(50 * done / total);
      progressText.value = (check ? t('filesystem.edit.check') : t('flashFirmware.programming.progress', {
        done: done.toLocaleString(), total: total.toLocaleString(),
      })) + ' · ' + link;
    });
    if (!active) return;
    if (result === 'changed') emit('changed');
    else emit('saved', draft);
  } catch {
    if (active) emit('failed');
  } finally {
    if (active) emit('saving', false);
    saving.value = false;
  }
}
</script>
