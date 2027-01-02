<template>
  <section class="overview mb-3" data-testid="image-diff">
    <p v-if="failed" role="alert">{{ t('compareUx.incomplete') }}</p>
    <v-progress-linear v-else-if="!diff" indeterminate />
    <template v-else>
      <div class="d-flex align-center flex-wrap ga-2">
        <strong>{{ t('diffUx.changed', { n: diff.count.toLocaleString(locale) }) }}</strong>
        <span>{{ t('diffUx.blocks', { n: diff.changed, total: diff.sectors.length }) }}</span>
        <v-spacer />
        <v-btn size="small" color="primary" variant="tonal" prepend-icon="mdi-code-brackets"
          data-testid="diff-open" @click="show = true">{{ t('diffUx.hex') }}</v-btn>
      </div>
      <p class="text-caption text-medium-emphasis">{{ t('diffUx.private') }}</p>
      <div class="map mt-2" aria-hidden="true">
        <span v-for="bin in diff.bins" :key="bin.start" class="tile" :title="describe(bin)"
          :style="{ flexGrow: bin.total, '--fill': fill(bin) }" />
      </div>
      <div v-if="firmware" class="mt-2 text-body-2" data-testid="diff-firmware">
        {{ t('diffUx.firmware') }} · <bdi>{{ firmware }}</bdi>
      </div>
      <details v-if="diff.rows.length" class="mt-2 text-body-2" data-testid="diff-usage">
        <summary class="cursor-pointer font-weight-medium">{{ t('diffUx.usage') }}</summary>
        <v-table density="compact" class="usage">
          <thead>
            <tr>
              <th>{{ t('binaryUx.fileOffset') }}</th>
              <th v-for="n in 2" :key="n">{{ t('compareUx.image', { n }) }}</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="row in diff.rows" :key="row.offset">
              <tr>
                <th scope="row"><bdi>{{ row.name }}</bdi> · {{ hex(row.offset) }}</th>
                <td v-for="(entry, i) in [row.before, row.after]" :key="i">
                  <template v-if="entry">
                    {{ entry.used.toLocaleString(locale) }} / {{ entry.total.toLocaleString(locale) }}
                    <v-progress-linear :model-value="entry.used * 100 / entry.total" color="primary" rounded />
                  </template>
                  <template v-else>—</template>
                </td>
              </tr>
              <tr v-if="row.before?.firmware || row.after?.firmware">
                <td colspan="3">
                  {{ t('diffUx.firmware') }} · <bdi>{{ sizes(row.before?.firmware, row.after?.firmware) }}</bdi>
                </td>
              </tr>
            </template>
          </tbody>
        </v-table>
      </details>
      <v-dialog v-model="show" max-width="940" scrollable>
        <v-card :title="t('diffUx.hex')" data-testid="diff-hex">
          <v-card-text>
            <p class="text-body-2">{{ t('diffUx.blocks', { n: diff.changed, total: diff.sectors.length }) }}</p>
            <div class="map interactive my-2" dir="ltr">
              <button v-for="bin in diff.bins" :key="bin.start" type="button" class="tile" :title="describe(bin)"
                :aria-label="describe(bin)" :aria-pressed="position >= bin.start && position < bin.end"
                :style="{ flexGrow: bin.total, '--fill': fill(bin) }" @click="position = bin.first" />
            </div>
            <p v-if="diff.masked" class="text-caption mb-2">{{ t('diffUx.masked') }}</p>
            <div class="d-flex align-center flex-wrap ga-2 mb-3">
              <v-btn size="small" variant="tonal" prepend-icon="mdi-chevron-left" :disabled="previous == null"
                data-testid="diff-prev" @click="position = previous!">{{ t('diffUx.previous') }}</v-btn>
              <code aria-live="polite" data-testid="diff-offset">{{ hex(position) }}</code>
              <v-btn size="small" variant="tonal" append-icon="mdi-chevron-right" :disabled="next == null"
                data-testid="diff-next" @click="position = next!">{{ t('diffUx.next') }}</v-btn>
              <v-spacer />
              <div class="d-flex align-center text-body-2">
                <v-btn size="small" variant="text" icon="mdi-chevron-left" :aria-label="t('hexUx.prev')"
                  :disabled="page === 0" @click="position = (page - 1) * pageSize" />
                {{ t('hexUx.page', { n: page + 1, total: pages }) }}
                <v-btn size="small" variant="text" icon="mdi-chevron-right" :aria-label="t('hexUx.next')"
                  :disabled="page + 1 >= pages" @click="position = (page + 1) * pageSize" />
              </div>
            </div>
            <div class="viewport" :style="{ '--columns': columns }" dir="ltr" tabindex="0" role="region" :aria-label="t('diffUx.hex')">
              <table>
                <thead>
                  <tr>
                    <th>{{ t('binaryUx.fileOffset') }}</th>
                    <th v-for="(image, i) in images" :key="i">
                      {{ t('compareUx.image', { n: i + 1 }) }} · <bdi>{{ image.name }}</bdi>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in rows" :key="row.offset">
                    <th scope="row">{{ hex(row.offset) }}</th>
                    <td v-for="side in sides" :key="side" :class="side">
                      <span v-for="cell in row.cells" :key="cell.offset" :title="hex(cell.offset)"
                        :class="{ changed: cell.changed, current: cell.offset === position }">{{ cell[side] }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn @click="show = false">{{ t('filesystem.preview.close') }}</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { adjacentByte, hexCell, imageDifferences, type ImageDifferences, type ImagePair } from '../utils/imageDiff';
import { hex } from '../utils/firmware';

const { images } = defineProps<{ images: ImagePair }>();
const { t, locale } = useI18n();
const diff = shallowRef<ImageDifferences>();
const position = ref(0);
const show = ref(false);
const failed = ref(false);
const sides = ['before', 'after'] as const;
const { width } = useDisplay();
const columns = computed(() => width.value < 420 ? 2 : width.value < 660 ? 4 : 8);
const pageSize = computed(() => 16 * columns.value);
const page = computed(() => Math.floor(position.value / pageSize.value));
const pages = computed(() => Math.ceil((diff.value?.length ?? 0) / pageSize.value));
const previous = computed(() => diff.value && adjacentByte(images, diff.value, position.value, -1));
const next = computed(() => diff.value && adjacentByte(images, diff.value, position.value, 1));

watch(() => images, async (pair, _, onCleanup) => {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  failed.value = false;
  diff.value = undefined;
  show.value = false;
  try {
    const result = await imageDifferences(pair, controller.signal);
    if (controller.signal.aborted) return;
    diff.value = result;
    position.value = result.sectors.find(s => s.first >= 0)?.first ?? 0;
  } catch {
    if (!controller.signal.aborted) failed.value = true;
  }
}, { immediate: true });

type Bin = ImageDifferences['bins'][number];
const fill = (bin: Bin) => (bin.changed ? 0.32 + 0.68 * bin.changed / bin.total : 0);
const describe = (bin: Bin) => hex(bin.start) + ' – ' + hex(bin.end - 1) + ' · ' +
  t('diffUx.blocks', { n: bin.changed, total: bin.total });
const firmware = computed(() => images[0].kind === 'executable' && images[1].kind === 'executable' &&
  sizes(images[0].binary.imageBytes, images[1].binary.imageBytes));

function sizes(before?: number, after?: number) {
  const bytes = (n?: number) => n == null ? '—' : t('filesystem.inspection.bytes', {
    count: n.toLocaleString(locale.value),
  });
  const delta = before == null || after == null ? 0 : after - before;
  return bytes(before) + ' → ' + bytes(after) + (delta ? ' (' + (delta > 0 ? '+' : '') + bytes(delta) + ')' : '');
}

const rows = computed(() => {
  const index = diff.value;
  if (!index) return [];
  const result = [];
  const start = page.value * pageSize.value;
  for (let offset = start; offset < Math.min(index.length, start + pageSize.value); offset += columns.value) {
    const cells = Array.from({ length: Math.min(columns.value, index.length - offset) }, (_, i) => hexCell(images, index, offset + i));
    result.push({ offset, cells });
  }
  return result;
});
</script>

<style scoped>
.overview { padding: 12px; border: 1px solid rgba(var(--v-theme-on-surface), .18); border-radius: 8px; }
.map { display: flex; gap: 1px; height: 12px; }
.map.interactive { height: 32px; }
.tile { position: relative; flex-basis: 0; min-width: 0; background: rgba(var(--v-theme-on-surface), .08); }
.tile::before { content: ''; position: absolute; inset: 0; background: rgb(var(--v-theme-primary)); opacity: var(--fill); }
.tile:is(:hover, :focus-visible, [aria-pressed=true]) { outline: 2px solid currentColor; z-index: 1; }
.usage :deep(table) { table-layout: fixed; }
.usage :is(th, td) { padding: 6px; overflow-wrap: anywhere; }
.viewport { overflow: auto; }
.viewport table { border-collapse: collapse; width: 100%; table-layout: fixed; font-size: .875rem; }
.viewport th { font-weight: 500; text-align: start; overflow-wrap: anywhere; }
.viewport thead th { padding-block: 6px; vertical-align: bottom; }
.viewport th:first-child { width: 5.4rem; }
.viewport tbody { font: .86rem/1.85 ui-monospace, monospace; }
.viewport tr:nth-child(odd) { background: rgba(var(--v-theme-on-surface), .04); }
.viewport span { display: inline-block; width: calc(100% / var(--columns)); text-align: center; }
.changed { font-weight: bold; text-decoration: underline; }
.before .changed { background: rgba(var(--v-theme-error), .18); }
.after .changed { background: rgba(var(--v-theme-success), .2); }
.current { outline: 2px solid rgb(var(--v-theme-primary)); outline-offset: -1px; }
@media (max-width: 720px) {
  .map.interactive { height: auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(18px, 1fr)); grid-auto-rows: 24px; }
  .viewport tbody { font-size: .8rem; }
}
</style>
