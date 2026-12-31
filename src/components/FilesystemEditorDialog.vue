<template>
  <v-dialog :model-value="!!draft" max-width="920" scrollable persistent>
    <v-card v-if="draft">
      <v-card-title class="text-wrap">{{ t('editorUx.edit', { file: draft.path }) }}</v-card-title>
      <v-card-text>
        <v-alert v-if="draft.text === undefined" type="warning" variant="tonal">
          {{ t('editorUx.textLimit', { size: maxTextSize / 1024 }) }}
        </v-alert>
        <template v-else>
          <v-textarea v-model="content" class="editor" :label="t('editorUx.content')" rows="14" autofocus
            autocorrect="off" autocapitalize="off" :spellcheck="false" :disabled="busy" hide-details variant="outlined" />
          <div class="d-flex flex-wrap align-center ga-2 mt-2">
            <v-chip v-if="json" size="small" :color="jsonError ? 'error' : 'success'" role="status">
              {{ t(jsonError ? 'editorUx.invalidJson' : 'editorUx.validJson') }}
            </v-chip>
            <v-btn v-if="json" size="small" variant="tonal" :disabled="busy || jsonError" @click="format">
              {{ t('editorUx.format') }}
            </v-btn>
            <v-spacer />
            <span class="text-caption">{{ bytesLabel(encoded.length) }}</span>
          </div>
          <v-alert v-if="tooLarge || formatFailed || error" type="error" density="compact" variant="tonal" class="mt-2">
            {{ tooLarge || formatFailed ? t('editorUx.textLimit', { size: maxTextSize / 1024 }) : error }}
          </v-alert>
        </template>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <v-spacer />
        <v-btn :disabled="busy" @click="draft = null">{{ t('dialogs.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="busy"
          :disabled="busy || draft.text === undefined || content === draft.text || jsonError || tooLarge"
          @click="apply">{{ t('editorUx.stage') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-dialog :model-value="!!comparison" max-width="940" scrollable @update:model-value="finish(false)">
    <v-card v-if="comparison">
      <v-card-title class="text-wrap">{{ t('filesystem.edit.overwrite') }}</v-card-title>
      <v-card-text>
        <v-select v-if="replacements.length > 1" v-model="index" density="compact"
          :items="replacements.map((file, value) => ({ title: file.path, value }))"
          :label="t('editorUx.overwrites', { count: replacements.length })" />
        <p v-else><bdi>{{ replacements[index].path }}</bdi></p>
        <v-chip size="small" class="my-2" color="info">{{ comparison.status }}</v-chip>
        <div class="comparison">
          <div v-for="side in comparison.sides" :key="side.title">
            <strong>{{ side.title }}</strong> · {{ bytesLabel(side.bytes.length) }}
            <pre v-if="side.text !== undefined" dir="auto">{{ side.text }}</pre>
          </div>
        </div>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn @click="finish(false)">{{ t('dialogs.cancel') }}</v-btn>
        <v-btn color="warning" variant="flat" @click="finish(true)">{{ t('dialogs.confirm') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { decodeText, encodeText, formatJson, maxTextSize, type FileTools, type Replacement } from '../utils/filesystemTools';
import type { LittlefsUploadPayload } from '../types/littlefs';

const props = defineProps<{ tools: FileTools; busy: boolean; error?: string | null }>();
const { t, locale } = useI18n();
const bytesLabel = (n: number) => t('filesystem.inspection.bytes', { count: n.toLocaleString(locale.value) });
const draft = shallowRef<{ path: string; bytes: Uint8Array; text?: string } | null>(null);
const content = ref('');
const formatFailed = ref(false);
const json = computed(() => !!draft.value?.path.toLowerCase().endsWith('.json'));
const jsonError = computed(() => {
  if (!json.value) return false;
  try { JSON.parse(content.value); return false; } catch { return true; }
});
const encoded = computed(() => draft.value?.text !== undefined
  ? encodeText(content.value, draft.value.bytes) : new Uint8Array());
const tooLarge = computed(() => encoded.value.length > maxTextSize);

function edit(path: string) {
  const bytes = props.tools.getFile(path);
  if (!bytes) return;
  const text = decodeText(bytes);
  draft.value = { path, bytes, text };
  content.value = text ?? '';
  formatFailed.value = false;
}
watch(content, () => { formatFailed.value = false; });
function format() {
  try { content.value = formatJson(content.value); } catch { formatFailed.value = true; }
}
async function apply() {
  const file = draft.value;
  if (!file || props.busy || jsonError.value || tooLarge.value) return;
  if (await props.tools.writeText(file.path, file.bytes, encoded.value)) draft.value = null;
}

const replacements = shallowRef<Replacement[]>([]);
const index = ref(0);
let resolve: ((result: boolean) => void) | undefined;
const comparison = computed(() => {
  const item = replacements.value[index.value];
  if (!item) return;
  const { before, after } = item;
  const different = before.findIndex((byte, i) => byte !== after[i]);
  const status = different < 0 && before.length === after.length ? t('editorUx.identical')
    : t('editorUx.difference', { offset: '0x' + (different < 0 ? before.length : different).toString(16).toUpperCase() });
  const sides = [
    { title: t('editorUx.current'), bytes: before, text: decodeText(before) },
    { title: t('editorUx.incoming'), bytes: after, text: decodeText(after) },
  ];
  return { sides, status };
});

function finish(confirm: boolean) {
  resolve?.(confirm);
  resolve = undefined;
  replacements.value = [];
}
let closed = false;
onBeforeUnmount(() => {
  closed = true;
  finish(false);
});
function upload(batch: LittlefsUploadPayload[]) {
  return props.tools.upload(batch, files => new Promise<boolean>(done => {
    if (closed) return done(false);
    index.value = 0;
    replacements.value = files;
    resolve = done;
  }));
}
defineExpose({ edit, upload });
</script>

<style scoped>
.editor :deep(textarea),
.comparison pre {
  font: 0.9rem/1.5 ui-monospace, monospace;
  tab-size: 2;
}
.comparison {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr));
  gap: 12px;
}
.comparison pre {
  margin-top: 6px;
  padding: 12px;
  border: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
  max-height: 42vh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
