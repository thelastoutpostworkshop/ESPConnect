<template>
  <v-dialog v-model="open" max-width="780" scrollable>
    <template #activator="{ props }">
      <slot name="activator" :props="props">
        <v-btn v-bind="props" variant="text" size="small" prepend-icon="mdi-file-compare" data-testid="compare-backups">
          {{ t('compareUx.compare') }}
        </v-btn>
      </slot>
    </template>
    <v-card :title="t('compareUx.compare')">
      <v-card-text>
        <p class="mb-3">{{ t('compareUx.hint') }}</p>
        <v-row density="compact">
          <v-col v-for="n in 2" :key="n" cols="12" sm="6">
            <v-text-field v-if="n === 1 && initial" :label="t('compareUx.image', { n })"
              variant="outlined" density="compact" :model-value="initial.name" readonly />
            <v-file-input v-else :label="t('compareUx.image', { n })" variant="outlined" density="compact"
              :data-testid="'backup-' + n" :disabled="!!busy" @update:model-value="select(n - 1, $event)" />
          </v-col>
        </v-row>
        <div v-if="live" class="mb-4 d-flex ga-2 flex-wrap align-center">
          <v-btn size="small" prepend-icon="mdi-chip" variant="tonal" data-testid="compare-board"
            :loading="busy === 'board'" :disabled="!(initial || files[0]) || !!busy" @click="compare('board')">
            {{ t('compareUx.board') }}
          </v-btn>
          <span v-if="!result?.board || result.readBytes" class="text-body-2 text-medium-emphasis">{{ t('compareUx.liveNote') }}</span>
          <template v-if="live.readFlash">
            <v-btn size="small" prepend-icon="mdi-memory" variant="tonal" data-testid="compare-installed"
              :loading="busy === 'read'" :disabled="!(initial || files[0]) || !!busy || live.busy" @click="compare('read')">
              {{ t('compareUx.read') }}
            </v-btn>
            <span class="text-body-2 text-medium-emphasis">{{ t('compareUx.readNote') }}</span>
          </template>
          <v-progress-linear v-if="busy === 'read'" :model-value="progress" :indeterminate="!progress" />
        </div>
        <v-alert v-if="error" type="error" variant="tonal">{{ t(error) }}</v-alert>
        <div v-if="result" role="status" data-testid="backup-diff">
          <v-alert :type="result.identical ? 'success' : 'info'" variant="tonal" class="mb-3">
            <template v-if="result.readBytes">{{ t('compareUx.readBytes', { count: result.readBytes.toLocaleString(locale) }) }}</template>
            <template v-else>{{ t(result.board ? 'compareUx.liveNote' : result.identical ? 'compareUx.same' : 'compareUx.different') }}</template>
            <span v-if="result.outside != null" class="d-block">
              {{ t('compareUx.outside', { count: result.outside.toLocaleString(locale) }) }}
            </span>
          </v-alert>
          <template v-if="pair">
            <ImageDiff :images="pair" />
            <ImageDiffText ref="textViewer" :images="pair" />
          </template>
          <v-table density="compact" class="fields">
            <thead>
              <tr>
                <th>{{ t('imageUx.info') }}</th>
                <th><bdi>{{ initial?.name ?? files[0]?.name }}</bdi></th>
                <th><bdi>{{ result.board ? t('compareUx.live') : files[1]?.name }}</bdi></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="field in result.fields" :key="field.label" :class="{ changed: field.before !== field.after }">
                <th scope="row">{{ t(field.label) }}</th>
                <td><bdi>{{ field.before }}</bdi></td>
                <td><bdi>{{ field.after }}</bdi></td>
              </tr>
            </tbody>
          </v-table>
          <div v-for="(row, index) in result.rows" :key="index" class="mt-3">
            <strong>{{ hex(row.offset) }} · <bdi>{{ row.name }}</bdi></strong>
            <v-chip class="ms-2" size="small" :color="row.change === 'unchanged' ? undefined : 'primary'">
              {{ t('labUx.' + row.change) }}
            </v-chip>
            <span v-if="row.contents" class="ms-2 text-body-2">{{ t('compareUx.contents.' + row.contents) }}</span>
            <div v-for="detail in row.fields" :key="detail.label" class="text-body-2 text-break">
              <span class="text-medium-emphasis">{{ t(detail.label) }}</span> · <bdi>{{ detail.before }}</bdi>
              <template v-if="detail.before !== detail.after"> → <bdi>{{ detail.after }}</bdi></template>
            </div>
            <p v-if="row.incomplete" class="text-medium-emphasis">{{ t('compareUx.incomplete') }}</p>
            <div v-if="row.files || row.keys" class="ms-3 mt-1 text-body-2">
              <span v-if="row.keys" class="text-medium-emphasis">{{ t('compareUx.keys', { count: row.keys.length }) }}</span>
              <span v-if="row.files && !row.files.length">{{ t('labUx.sameFiles') }}</span>
              <v-virtual-scroll v-if="row.files?.length || row.keys?.length" :items="row.files ?? row.keys ?? []" :max-height="200">
                <template #default="{ item }">
                  <div class="d-flex align-center flex-wrap ga-2">
                    <span class="text-break">{{ t('labUx.' + item.change) }} · <bdi>{{ item.path }}</bdi></span>
                    <v-btn v-if="pair && row.files && item.change === 'modified'" size="small" variant="text"
                      color="primary" data-testid="diff-text" @click="textViewer?.show(row.offset, item.path)">
                      {{ t('diffUx.text') }}
                    </v-btn>
                  </div>
                </template>
              </v-virtual-scroll>
            </div>
          </div>
        </div>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <v-btn v-if="result" prepend-icon="mdi-download" data-testid="compare-export" @click="exportReport">
          {{ t('compareUx.export') }}
        </v-btn>
        <v-spacer />
        <v-btn @click="open = false">{{ t('dialogs.cancel') }}</v-btn>
        <v-btn color="primary" :loading="busy === 'files'" :disabled="!(initial || files[0]) || !files[1] || !!busy" @click="compare('files')">
          {{ t('compareUx.compare') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
<script setup lang="ts">
import { ref, shallowRef, watch, onBeforeUnmount, useTemplateRef } from 'vue';
import ImageDiff from './ImageDiff.vue';
import ImageDiffText from './ImageDiffText.vue';
import type { ImagePair } from '../utils/imageDiff';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import { compareBoard, compareImages, compareInstalled, comparisonReport, type BoardLayout, type ImageComparison } from '../utils/backupDiff';
import { hex } from '../utils/firmware';

const emit = defineEmits<{ download: [name: string, data: Uint8Array] }>();
const { openImage, live, initial } = defineProps<{
  openImage: (file: File) => Promise<LocalImage>;
  live?: BoardLayout;
  initial?: LocalImage;
}>();
const { t, locale } = useI18n();
const open = ref(false);
type Mode = 'board' | 'files' | 'read';
const busy = ref<Mode>();
const progress = ref(0);
const error = ref('');
const files = ref<(File | undefined)[]>([]);
const result = shallowRef<ImageComparison>();
const pair = shallowRef<ImagePair>();
const textViewer = useTemplateRef('textViewer');
let controller: AbortController | undefined;
let retained: LocalImage[] = [];

function release(images: LocalImage[]) {
  return Promise.allSettled(images.map(image => 'reader' in image ? image.reader.close() : undefined));
}

function resetResult() {
  result.value = undefined;
  pair.value = undefined;
  void release(retained);
  retained = [];
}

function select(index: number, input: File | File[] | null) {
  files.value[index] = Array.isArray(input) ? input[0] : input ?? undefined;
  resetResult();
  error.value = '';
}

function clear() {
  controller?.abort();
  busy.value = undefined;
  error.value = '';
  resetResult();
  files.value = [];
}
watch(open, value => { if (!value) clear(); });
onBeforeUnmount(clear);

function exportReport() {
  if (!result.value) return;
  const report = JSON.stringify(comparisonReport(result.value), null, 2);
  emit('download', 'espconnect-comparison.json', new TextEncoder().encode(report));
}

async function compare(mode: Mode) {
  const [a, b] = files.value;
  const board = mode === 'files' ? undefined : live;
  if (!(initial || a) || (mode === 'files' ? !b : !board) || busy.value) return;
  controller = new AbortController();
  const { signal } = controller;
  busy.value = mode;
  progress.value = 0;
  error.value = '';
  resetResult();
  const owned: LocalImage[] = [];
  const load = async (file: File) => {
    const image = await openImage(file);
    owned.push(image);
    signal.throwIfAborted();
    return image;
  };
  try {
    const first = initial ?? await load(a!);
    if (!board) {
      const second = await load(b!);
      const diff = await compareImages(first, second, signal);
      signal.throwIfAborted();
      result.value = diff;
      // Keep local readers for on-demand text comparisons only while the
      // result is visible. The caller retains ownership of the initial image.
      if (first.kind !== 'nvs') {
        pair.value = [first, second];
        retained = owned.splice(0);
      }
      return;
    }
    const diff = mode === 'read' ? await compareInstalled(first, board, signal, value => {
      if (!signal.aborted) progress.value = value;
    }) : compareBoard(first, board);
    if (!signal.aborted) result.value = diff;
  } catch (cause) {
    if (!signal.aborted) {
      const reason = cause instanceof Error ? cause.message : '';
      error.value = reason === 'board' ? 'imageUx.hint' : reason === 'large' ? 'binaryUx.large'
        : reason === 'noMatches' ? 'compareUx.noMatches' : mode === 'read' ? 'compareUx.readError' : 'compareUx.invalid';
    }
  } finally {
    await release(owned);
    if (!signal.aborted) busy.value = undefined;
  }
}
</script>

<style scoped>
.fields :deep(table) { table-layout: fixed; }
.fields :is(th, td) { overflow-wrap: anywhere; white-space: normal; }
.fields th { text-align: start; }
.changed { background: rgba(var(--v-theme-primary), .09); font-weight: 600; }
@media (max-width: 600px) {
  .fields :is(th, td) { padding-inline: 4px; font-size: .8rem; }
}
</style>
