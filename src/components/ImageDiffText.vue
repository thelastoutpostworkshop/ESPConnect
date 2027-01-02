<template>
  <v-dialog v-model="visible" max-width="1040" scrollable>
    <v-card :title="t('diffUx.text')" data-testid="diff-text-view">
      <v-card-text>
        <p class="mb-2 text-break"><bdi>{{ path }}</bdi></p>
        <p v-if="failed" role="alert">{{ t('diffUx.invalid') }}</p>
        <v-progress-linear v-else-if="!rows" indeterminate />
        <table v-else dir="ltr">
          <thead>
            <tr>
              <th v-for="(image, i) in images" :key="i">{{ t('compareUx.image', { n: i + 1 }) }} · <bdi>{{ image.name }}</bdi></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in rows.slice(page * limit, (page + 1) * limit)" :key="i" :class="{ changed: row.changed }">
              <td><div v-if="row.left"><small>{{ row.left }}</small><code>{{ display(row.before) }}</code></div></td>
              <td><div v-if="row.right"><small>{{ row.right }}</small><code>{{ display(row.after) }}</code></div></td>
            </tr>
          </tbody>
        </table>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <template v-if="rows && rows.length > limit">
          <v-btn variant="text" icon="mdi-chevron-left" :disabled="!page" :aria-label="t('hexUx.prev')" @click="page--" />
          {{ t('hexUx.page', { n: page + 1, total: Math.ceil(rows.length / limit) }) }}
          <v-btn variant="text" icon="mdi-chevron-right" :disabled="(page + 1) * limit >= rows.length"
            :aria-label="t('hexUx.next')" @click="page++" />
        </template>
        <v-spacer />
        <v-btn @click="visible = false">{{ t('filesystem.preview.close') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { fileText, type ImagePair, type TextChange } from '../utils/imageDiff';

const { images } = defineProps<{ images: ImagePair }>();
const { t } = useI18n();
const path = ref('');
const rows = shallowRef<TextChange[]>();
const limit = 100;
const page = ref(0);
const visible = ref(false);
const failed = ref(false);
let controller: AbortController | undefined;
const display = (line?: string) => line?.replace(/\r/g, '␍').replace(/\uFEFF/g, '⟨BOM⟩');

function clear() {
  controller?.abort();
  rows.value = undefined;
  path.value = '';
  page.value = 0;
  failed.value = false;
}

async function show(offset: number, name: string) {
  clear();
  path.value = name;
  visible.value = true;
  controller = new AbortController();
  const { signal } = controller;
  try {
    const result = await fileText(images, offset, name, signal);
    if (signal.aborted) return;
    page.value = Math.floor(Math.max(0, result.findIndex(row => row.changed)) / limit);
    rows.value = result;
  } catch {
    if (!signal.aborted) failed.value = true;
  }
}

watch(visible, value => { if (!value) clear(); });
onBeforeUnmount(clear);
defineExpose({ show });
</script>

<style scoped>
table { table-layout: fixed; width: 100%; font-size: .875rem; border-collapse: collapse; }
td, th { vertical-align: top; overflow-wrap: anywhere; padding: 2px 6px; text-align: start; }
td + td { border-inline-start: 1px solid rgba(var(--v-theme-on-surface), .2); }
td div { display: flex; align-items: baseline; gap: 8px; }
small { flex: none; opacity: .75; user-select: none; font-variant-numeric: tabular-nums; }
code { white-space: pre-wrap; tab-size: 2; }
.changed td:first-child { background: rgba(var(--v-theme-error), .15); }
.changed td:last-child { background: rgba(var(--v-theme-success), .15); }
.changed small { font-weight: bold; }
@media (max-width: 500px) { small { display: none; } }
</style>
