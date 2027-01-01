<template>
  <v-dialog :model-value="!!draft" max-width="960" scrollable persistent :fullscreen="mobile"
    :aria-label="draft ? t('editorUx.edit', { file: draft.path }) : undefined">
    <v-card v-if="draft">
      <v-card-title class="d-flex flex-wrap align-center ga-2 text-wrap">
        <span class="text-break">{{ t('editorUx.edit', { file: draft.path }) }}</span>
        <v-spacer />
        <v-btn v-if="draft.original && draft.text !== undefined" size="small" variant="tonal" :disabled="busy"
          :prepend-icon="comparing ? 'mdi-pencil' : 'mdi-compare-horizontal'" @click="comparing = !comparing">
          {{ t(comparing ? 'previewUx.back' : 'previewUx.compare') }}
        </v-btn>
      </v-card-title>
      <v-card-text>
        <v-alert v-if="draft.text === undefined" type="warning" variant="tonal">
          {{ t('editorUx.textLimit', { size: maxTextSize / 1024 }) }}
        </v-alert>
        <template v-else>
          <FilesystemTextComparison v-if="comparing && draft.original" :before="draft.original" :after="encoded"
            :left="t('previewUx.original')" :right="t('previewUx.draft')" />
          <v-textarea v-show="!comparing" v-model="content" class="editor" :label="t('editorUx.content')" rows="14" autofocus
            @keydown.ctrl.enter.prevent="apply" @keydown.meta.enter.prevent="apply"
            autocorrect="off" autocapitalize="off" :spellcheck="false" :disabled="busy" hide-details variant="outlined" />
          <div class="d-flex flex-wrap align-center ga-2 mt-2">
            <v-chip v-if="json" size="small" :color="jsonError ? 'error' : 'success'" role="status">
              {{ t(jsonError ? 'editorUx.invalidJson' : 'editorUx.validJson') }}
            </v-chip>
            <v-btn v-if="json && !comparing" size="small" variant="tonal" :disabled="busy || jsonError" @click="format">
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
          :disabled="!canApply" aria-keyshortcuts="Control+Enter Meta+Enter"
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
        <FilesystemTextComparison :before="comparison.before" :after="comparison.after"
          :left="t('editorUx.current')" :right="t('editorUx.incoming')" />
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
import { useDisplay } from 'vuetify';
import FilesystemTextComparison from './FilesystemTextComparison.vue';
import { useI18n } from 'vue-i18n';
import { decodeText, encodeText, formatJson, maxTextSize, type FileTools, type Replacement } from '../utils/filesystemTools';
import type { LittlefsUploadPayload } from '../types/littlefs';

const props = defineProps<{ tools: FileTools; busy: boolean; error?: string | null }>();
const { t, locale } = useI18n();
const { smAndDown: mobile } = useDisplay();
const comparing = ref(false);
const bytesLabel = (n: number) => t('filesystem.inspection.bytes', { count: n.toLocaleString(locale.value) });
const draft = shallowRef<{ path: string; bytes: Uint8Array; original?: Uint8Array; text?: string } | null>(null);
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
const canApply = computed(() => !props.busy && draft.value?.text !== undefined &&
  content.value !== draft.value.text && !jsonError.value && !tooLarge.value);

function edit(path: string) {
  const bytes = props.tools.getFile(path);
  if (!bytes) return;
  const text = decodeText(bytes);
  comparing.value = false;
  draft.value = { path, bytes, text, original: props.tools.getOriginal(path) };
  content.value = text ?? '';
  formatFailed.value = false;
}
watch(content, () => { formatFailed.value = false; });
function format() {
  try { content.value = formatJson(content.value); } catch { formatFailed.value = true; }
}
async function apply() {
  const file = draft.value;
  if (!file || !canApply.value) return;
  if (await props.tools.writeText(file.path, file.bytes, encoded.value)) draft.value = null;
}

const replacements = shallowRef<Replacement[]>([]);
const index = ref(0);
let resolve: ((result: boolean) => void) | undefined;
const comparison = computed(() => replacements.value[index.value]);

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
.editor :deep(textarea) {
  font: 0.9rem/1.5 ui-monospace, monospace;
  tab-size: 2;
}
</style>
