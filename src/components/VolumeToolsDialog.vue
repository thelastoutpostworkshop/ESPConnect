<template>
  <v-dialog :model-value="!!mode" max-width="600" scrollable :persistent="busy || (mode === 'newFile' && !!content)"
    @update:model-value="close">
    <v-card v-if="mode">
      <v-card-title class="text-wrap">{{ t('volumeTools.' + mode) }}</v-card-title>
      <v-card-text v-if="mode === 'storage'">
        <p class="mb-1">{{ t('volumeTools.summary', { count: usage.files.length, size: bytes(usage.total) }) }}</p>
        <p class="text-caption text-medium-emphasis mb-4">{{ t('volumeTools.logical') }}</p>
        <div v-for="item in largest" :key="item.path" class="mb-3">
          <div class="d-flex align-center justify-space-between ga-3 mb-1">
            <bdi class="path">{{ item.path }}</bdi>
            <span class="text-no-wrap text-caption">{{ bytes(item.size) }}</span>
          </div>
          <v-progress-linear :model-value="usage.total ? 100 * item.size / usage.total : 0" rounded color="primary"
            :aria-label="item.path" :aria-valuetext="bytes(item.size)" height="6" />
        </div>
        <v-pagination v-if="pages > 1" v-model="page" :length="pages" :total-visible="3" density="compact" />
      </v-card-text>
      <v-card-text v-else>
        <p class="d-flex align-center ga-2 mb-4">
          <v-icon size="small">{{ mode === 'newFile' ? 'mdi-folder-outline' : 'mdi-file-tree-outline' }}</v-icon>
          <bdi class="path">{{ mode === 'newFile' ? currentPath : source }}</bdi>
        </p>
        <v-select v-if="mode !== 'newFile'" v-model="folder" :items="folders" :label="t('volumeTools.destination')"
          :disabled="busy" variant="outlined" density="comfortable" />
        <v-text-field v-model="name" :label="t(mode === 'newFile' ? 'volumeTools.name' : 'filesystem.edit.newName')"
          :error-messages="issue ? t('volumeTools.' + issue) : []" :autofocus="mode === 'newFile'"
          :disabled="busy" variant="outlined" density="comfortable" autocomplete="off" autocapitalize="off"
          :spellcheck="false" @keydown.enter.prevent="submit" />
        <template v-if="mode === 'newFile'">
          <v-textarea v-model="content" class="mt-2 contents" :label="t('editorUx.content')" rows="8" variant="outlined"
            :disabled="busy" autocapitalize="off" autocorrect="off" :spellcheck="false" hide-details />
          <div class="d-flex align-center flex-wrap ga-2 mt-2">
            <v-chip v-if="json && !tooLarge" role="status" size="small" :color="invalidJson ? 'error' : 'success'">
              {{ t(invalidJson ? 'editorUx.invalidJson' : 'editorUx.validJson') }}
            </v-chip>
            <v-btn v-if="json" size="small" variant="tonal" :disabled="busy || invalidJson || tooLarge" @click="format">
              {{ t('editorUx.format') }}
            </v-btn>
            <v-spacer />
            <span class="text-caption">{{ bytes(length) }}</span>
          </div>
          <v-alert v-if="tooLarge || formatFailed" class="mt-2" type="error" variant="tonal" density="compact">
            {{ t('editorUx.textLimit', { size: maxTextSize / 1024 }) }}
          </v-alert>
        </template>
        <p v-else-if="folder && name && !issue" class="text-medium-emphasis">
          <v-icon size="small">mdi-arrow-right</v-icon> <bdi class="path">{{ destinationPath(folder, name) }}</bdi>
        </p>
        <v-alert v-if="failed" class="mt-2" type="error" variant="tonal" density="compact">
          {{ error || t('filesystem.edit.invalid') }}
        </v-alert>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <v-spacer />
        <v-btn :disabled="busy" @click="close">
          {{ t(mode === 'storage' ? 'filesystem.preview.close' : 'dialogs.cancel') }}
        </v-btn>
        <v-btn v-if="mode !== 'storage'" color="primary" variant="flat" :disabled="!ready" :loading="sending" @click="submit">
          {{ t(mode === 'newFile' ? 'filesystem.dialog.create' : 'volumeTools.' + mode) }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PartitionId } from '../types/filesystem';
import { formatJson, maxTextSize, type FileTools } from '../utils/filesystemTools';
import { destinationIssue, destinationPath, fileUsage, type VolumeOperation } from '../utils/volumeTools';

const props = defineProps<{
  tools: FileTools;
  currentPath: string;
  fsLabel: string;
  busy: boolean;
  readOnly: boolean;
  selectedPartitionId?: PartitionId | null;
  error?: string | null;
}>();
const { t, locale } = useI18n();
const bytes = (n: number) => t('filesystem.inspection.bytes', { count: n.toLocaleString(locale.value) });
const mode = ref<VolumeOperation['kind'] | 'storage' | null>(null);
const source = ref('');
const name = ref('');
const folder = ref<string | null>(null);
const content = ref('');
const sending = ref(false);
const failed = ref(false);
const formatFailed = ref(false);

const entries = computed(() => props.tools.allEntries());
const folders = computed(() => ['/', ...entries.value
  .filter(entry => entry.type === 'dir' && entry.path !== source.value && !entry.path.startsWith(source.value + '/'))
  .map(entry => entry.path).sort()]);
const issue = computed(() => {
  if (!folder.value || !name.value) return;
  const fs = props.fsLabel === 'SPIFFS' ? 'spiffs' : props.fsLabel === 'FATFS' ? 'fatfs' : 'littlefs';
  return destinationIssue(entries.value, fs, folder.value, name.value, source.value || undefined);
});
const length = computed(() => new TextEncoder().encode(content.value).length);
const tooLarge = computed(() => length.value > maxTextSize);
const json = computed(() => mode.value === 'newFile' && /\.json$/i.test(name.value));
const invalidJson = computed(() => {
  if (!json.value || tooLarge.value) return false;
  try { JSON.parse(content.value); return false; } catch { return true; }
});
const ready = computed(() => !!name.value && !!folder.value && !issue.value && !invalidJson.value &&
  !tooLarge.value && !sending.value && !props.busy && !props.readOnly);

const page = ref(1);
const perPage = 10;
const usage = computed(() => fileUsage(entries.value));
const pages = computed(() => Math.ceil(usage.value.files.length / perPage));
const largest = computed(() => usage.value.files.slice((page.value - 1) * perPage, page.value * perPage));

function close() {
  mode.value = null;
  name.value = source.value = content.value = '';
  folder.value = null;
  failed.value = formatFailed.value = false;
}
watch([() => props.currentPath, () => props.selectedPartitionId, entries], close);
watch([name, content, folder], () => { failed.value = formatFailed.value = false; });

function newFile() {
  if (props.busy || props.readOnly) return;
  folder.value = props.currentPath;
  mode.value = 'newFile';
}

function transfer(path: string, move: boolean) {
  const file = entries.value.find(item => item.path === path);
  if (!file || props.busy || props.readOnly) return;
  source.value = path;
  name.value = file.name;
  mode.value = move ? 'move' : 'copy';
}

function storage() {
  if (props.busy) return;
  page.value = 1;
  mode.value = 'storage';
}

function format() {
  try { content.value = formatJson(content.value); } catch { formatFailed.value = true; }
}

async function submit() {
  if (!ready.value || !folder.value || !mode.value || mode.value === 'storage') return;
  const target = { folder: folder.value, name: name.value };
  const operation: VolumeOperation = mode.value === 'newFile'
    ? { ...target, kind: 'newFile', text: content.value }
    : { ...target, kind: mode.value, source: source.value };
  sending.value = true;
  try {
    if (await props.tools.stageOperation(operation)) close();
    else failed.value = true;
  } finally {
    sending.value = false;
  }
}

defineExpose({ newFile, transfer, storage });
</script>

<style scoped>
.path { overflow-wrap: anywhere; }
.contents :deep(textarea) {
  font: .9rem/1.5 ui-monospace, monospace;
  tab-size: 2;
}
</style>
