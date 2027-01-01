<template>
  <section class="hex" data-testid="image-hex" :aria-label="t('hexUx.title')">
    <header class="toolbar mb-3">
      <v-icon icon="mdi-code-brackets" color="primary" />
      <h2 class="text-h6 ma-0">{{ t('hexUx.title') }}</h2>
      <span class="text-body-2 text-medium-emphasis">{{ count(bytes.length) }}</span>
      <v-spacer />
      <v-dialog v-model="showStrings" max-width="780" scrollable>
        <template #activator="{ props: trigger }">
          <v-btn v-bind="trigger" variant="tonal" prepend-icon="mdi-format-text" data-testid="hex-strings"
            :disabled="!bytes.length">{{ t('hexUx.strings') }}</v-btn>
        </template>
        <v-card :title="t('hexUx.strings')">
          <v-card-text>
            <p class="text-body-2 text-medium-emphasis mb-3">{{ t('hexUx.hint') }}</p>
            <v-progress-linear v-if="!strings" indeterminate />
            <p v-else-if="!strings.rows.length">{{ t('hexUx.none') }}</p>
            <button v-for="row in strings?.rows" :key="row.offset" type="button" class="string-row"
              @click="select(row.offset, row.length); showStrings = false">
              <code>{{ hex(row.offset) }}</code>
              <code>{{ row.preview }}{{ row.length > row.preview.length ? '…' : '' }}</code>
            </button>
          </v-card-text>
          <v-card-actions>
            <v-btn variant="text" icon="mdi-chevron-left" :disabled="!strings || !past.length"
              :aria-label="t('hexUx.prev')" @click="previousStrings" />
            <v-btn variant="text" icon="mdi-chevron-right" :disabled="strings?.next == null"
              :aria-label="t('hexUx.next')" @click="nextStrings" />
            <v-spacer />
            <v-btn @click="showStrings = false">{{ t('filesystem.preview.close') }}</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </header>
    <p v-if="!bytes.length">{{ t('hexUx.empty') }}</p>
    <template v-else>
      <div class="overview">
        <div v-if="overview" class="distribution" aria-hidden="true">
          <span v-for="bin in overview.bins" :key="bin.offset" :style="{ flexGrow: bin.count }"
            :title="hex(bin.offset) + ' – ' + hex(bin.end - 1) + ' · ' + bin.occupied + '/' + bin.count"
            :class="{ current: pageStart >= bin.offset && pageStart < bin.end }">
            <i :style="{ height: (100 * bin.occupied / bin.count) + '%' }" />
          </span>
        </div>
        <v-progress-linear v-else indeterminate />
        <div v-if="overview" class="legend text-caption">
          <span>{{ t('hexUx.blocks') }}</span>
          <span class="occupied">{{ t('hexUx.data') }} · {{ overview.occupied.toLocaleString(locale) }}</span>
          <span class="blank">{{ t('hexUx.blank') }} · {{ (overview.total - overview.occupied).toLocaleString(locale) }}</span>
        </div>
      </div>

      <div class="toolbar mt-4">
        <v-select v-if="choices.length" variant="outlined" density="compact" hide-details class="wide"
          :label="t('hexUx.region')" :items="choices" :model-value="choice" data-testid="hex-region"
          @update:model-value="chooseRegion" />
        <v-text-field v-model="offset" :label="t('flashFirmware.backup.startOffset')" data-testid="hex-offset"
          variant="outlined" density="compact" hide-details :error="!selection" @update:model-value="resetSearch" @keydown.enter="jump" />
        <v-text-field v-model="length" :label="t('flashFirmware.backup.lengthBytes')" data-testid="hex-length"
          variant="outlined" density="compact" hide-details :error="!selection" @update:model-value="resetSearch" @keydown.enter="jump" />
        <v-btn variant="tonal" prepend-icon="mdi-arrow-right" data-testid="hex-jump" :disabled="!selection"
          @click="jump">{{ t('hexUx.jump') }}</v-btn>
        <v-btn variant="flat" color="primary" prepend-icon="mdi-download" data-testid="hex-extract"
          :disabled="!selection" @click="extract">{{ t('hexUx.extract') }}</v-btn>
      </div>
      <div v-if="!selection" role="alert" class="text-error text-body-2 mt-2">{{ t('hexUx.badRange') }}</div>

      <div class="toolbar mt-3">
        <v-text-field v-model="query" variant="outlined" density="compact" :label="t('hexUx.search')" hide-details
          class="wide" maxlength="512" prepend-inner-icon="mdi-magnify" data-testid="hex-query"
          @keydown.enter="find" />
        <v-btn-toggle v-model="mode" variant="outlined" color="primary" density="comfortable" mandatory>
          <v-btn value="text">{{ t('hexUx.text') }}</v-btn>
          <v-btn value="hex" data-testid="hex-mode">{{ t('hexUx.hex') }}</v-btn>
        </v-btn-toggle>
        <v-btn data-testid="hex-find" variant="tonal" prepend-icon="mdi-magnify" :loading="searching"
          :disabled="!query" @click="find">{{ t('hexUx.find') }}</v-btn>
      </div>
      <div role="status" class="text-body-2">
        <div v-if="query && !needle" class="mt-2 text-error">{{ t('hexUx.badHex') }}</div>
        <div v-else-if="lastMatch === -1" class="mt-2">{{ t('hexUx.miss') }}</div>
        <div v-else-if="lastMatch != null" class="mt-2">{{ t('hexUx.match', { offset: hex(lastMatch) }) }}</div>
      </div>

      <div class="toolbar mt-3 mb-2">
        <code dir="ltr">{{ hex(pageStart) }} – {{ hex(pageEnd - 1) }}</code>
        <span v-for="region in visibleRegions" :key="region.index" class="region" :class="'tone-' + region.index % 3">
          <bdi>{{ region.label }}</bdi>
        </span>
        <v-spacer />
        <div class="pager">
          <v-btn variant="text" icon="mdi-chevron-left" size="small" :disabled="!page"
            :aria-label="t('hexUx.prev')" @click="page--" />
          <span>{{ t('hexUx.page', { n: page + 1, total: pages }) }}</span>
          <v-btn variant="text" icon="mdi-chevron-right" size="small" data-testid="hex-next"
            :disabled="page + 1 >= pages" :aria-label="t('hexUx.next')" @click="page++" />
        </div>
      </div>
      <div class="viewport" tabindex="0" role="region" :aria-label="t('hexUx.title')" dir="ltr">
        <table>
          <thead>
            <tr>
              <th scope="col">{{ t('binaryUx.fileOffset') }}</th>
              <th scope="col"><span v-for="i in 16" :key="i" class="pair">{{ pair(i - 1) }}</span></th>
              <th scope="col">{{ t('hexUx.ascii') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.offset" data-testid="hex-row">
              <th scope="row">
                <button type="button" @click="select(row.offset, row.cells.length)">{{ hex(row.offset) }}</button>
              </th>
              <td><span v-for="cell in row.cells" :key="cell.offset" class="pair" :class="cell.color"
                :title="cell.title">{{ pair(cell.value) }}</span></td>
              <td class="ascii"><span v-for="cell in row.cells" :key="cell.offset" :class="cell.color"
                :title="cell.title">{{ cell.character }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { hex } from '../utils/firmware';
import {
  blockOverview, findBytes, hexPageBytes, hexRange, imageRegions, searchBytes, stringPage,
  type ImageRegion, type StringPage,
} from '../utils/imageHex';

const props = defineProps<{ bytes: Uint8Array; regions: readonly ImageRegion[]; initialOffset?: number }>();
const emit = defineEmits<{ download: [name: string, data: Uint8Array] }>();
const { t, locale } = useI18n();
const count = (n: number) => t('filesystem.inspection.bytes', { count: n.toLocaleString(locale.value) });
const pair = (value: number) => value.toString(16).padStart(2, '0').toUpperCase();
const page = ref(0);
const pageStart = computed(() => page.value * hexPageBytes);
const pageEnd = computed(() => Math.min(pageStart.value + hexPageBytes, props.bytes.length));
const pages = computed(() => Math.ceil(props.bytes.length / hexPageBytes));
const offset = ref('0x0');
const length = ref('1');
const selection = computed(() => hexRange(offset.value, length.value, props.bytes.length));
const overview = shallowRef<Awaited<ReturnType<typeof blockOverview>>>();
const choices = computed(() => imageRegions(props.regions, props.bytes.length)
  .map((r, index) => ({ ...r, index, title: r.label + ' · ' + hex(r.offset), value: index })));
const choice = computed(() => choices.value.find(r =>
  r.offset === selection.value?.offset && r.size === selection.value?.length)?.index);
const visibleRegions = computed(() => choices.value.filter(r =>
  r.offset < pageEnd.value && r.offset + r.size > pageStart.value));

const rows = computed(() => {
  const list = [];
  const range = selection.value;
  for (let at = pageStart.value; at < pageEnd.value; at += 16) {
    const cells = [];
    for (let i = at; i < Math.min(at + 16, pageEnd.value); ++i) {
      const value = props.bytes[i];
      const region = visibleRegions.value.find(r => i >= r.offset && i < r.offset + r.size);
      const selected = range && i >= range.offset && i < range.offset + range.length;
      cells.push({
        value, offset: i, character: value >= 32 && value < 127 ? String.fromCharCode(value) : '·',
        color: selected ? 'selected' : region ? 'tone-' + region.index % 3 : '',
        title: region ? hex(i) + ' · ' + region.label : hex(i),
      });
    }
    list.push({ offset: at, cells });
  }
  return list;
});

function select(at: number, size: number) {
  resetSearch();
  offset.value = hex(at);
  length.value = String(size);
  page.value = Math.floor(at / hexPageBytes);
}

function chooseRegion(index: number) {
  const region = choices.value[index];
  if (region) select(region.offset, region.size);
}

function jump() {
  if (selection.value) select(selection.value.offset, selection.value.length);
}

function extract() {
  if (!selection.value) return;
  const { offset: start, length: size } = selection.value;
  emit('download', 'range-' + hex(start) + '-' + hex(start + size - 1) + '.bin',
    props.bytes.subarray(start, start + size));
}

const query = ref('');
const mode = ref<'text' | 'hex'>('text');
const needle = computed(() => searchBytes(query.value, mode.value));
const lastMatch = ref<number>();
const searching = ref(false);
let search: AbortController | undefined;

function resetSearch() {
  search?.abort();
  searching.value = false;
  lastMatch.value = undefined;
}

async function find() {
  if (!needle.value || searching.value) return;
  const at = selection.value?.offset;
  const start = at != null && at >= pageStart.value && at < pageEnd.value
    ? at + (at === lastMatch.value ? 1 : 0) : pageStart.value;
  search = new AbortController();
  const { signal } = search;
  searching.value = true;
  const pattern = needle.value;
  try {
    const result = await findBytes(props.bytes, pattern, start, signal);
    if (signal.aborted) return;
    search = undefined;
    if (result >= 0) select(result, pattern.length);
    lastMatch.value = result;
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    if (!signal.aborted) searching.value = false;
  }
}

const showStrings = ref(false);
const strings = shallowRef<StringPage>();
const past = ref<number[]>([]);
const stringStart = ref(0);

function previousStrings() {
  stringStart.value = past.value.pop() ?? 0;
}

function nextStrings() {
  if (strings.value?.next == null) return;
  past.value.push(stringStart.value);
  stringStart.value = strings.value.next;
}

watch([query, mode], resetSearch, { flush: 'sync' });
onBeforeUnmount(resetSearch);

watch([showStrings, stringStart], async ([visible, at], _, onCleanup) => {
  strings.value = undefined;
  if (!visible) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const result = await stringPage(props.bytes, at, controller.signal);
    if (!controller.signal.aborted) strings.value = result;
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  }
});

watch(() => props.bytes, async (bytes, _, onCleanup) => {
  resetSearch();
  query.value = '';
  showStrings.value = false;
  stringStart.value = 0;
  past.value = [];
  overview.value = undefined;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const result = await blockOverview(bytes, controller.signal);
    if (!controller.signal.aborted) overview.value = result;
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  }
}, { immediate: true });

watch([() => props.bytes, () => props.initialOffset], ([bytes, initial]) => {
  const at = initial ?? 0;
  select(Number.isSafeInteger(at) && at >= 0 && at < bytes.length ? at : 0, 1);
}, { immediate: true });
</script>

<style scoped>
.hex {
  --accent: #80c6ff;
  --surface: rgba(var(--v-theme-on-surface), .045);
  --line: rgba(var(--v-theme-on-surface), .14);
  container-type: inline-size;
  min-width: 0;
}
.v-theme--light .hex { --accent: #0b579f; }
.toolbar, .legend, .pager { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.toolbar .v-input { flex: 1 1 9rem; min-width: 0; }
.toolbar .wide { flex: 3 1 15rem; }
.toolbar .v-btn, .toolbar .v-btn-toggle { min-height: 40px; }
.toolbar .v-btn:focus-visible, .viewport:focus-visible, button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.overview { padding: 12px; background: var(--surface); border-radius: 10px; }
.distribution { display: flex; gap: 1px; height: 24px; margin-bottom: 10px; }
.distribution span { display: flex; align-items: end; border-radius: 2px; background: var(--line); }
.distribution i { width: 100%; background: var(--accent); border-radius: inherit; }
.distribution .current { border-bottom: 3px solid rgb(var(--v-theme-on-surface)); }
.legend { gap: 4px 20px; }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend :is(.occupied, .blank)::before { content: ''; width: .85em; height: .85em; border-radius: 3px; }
.occupied::before { background: var(--accent); }
.blank::before { background: var(--line); }
.pager { gap: 6px; font-size: .875rem; }
.viewport { overflow: auto; border-radius: 10px; border: 1px solid var(--line); }
table { width: 100%; border-collapse: collapse; font: .875rem/1.7 ui-monospace, Consolas, monospace; }
thead { background: var(--surface); }
th, td { padding: 2px 8px; text-align: left; white-space: nowrap; }
th { font-weight: 500; }
thead th { padding-block: 5px; }
thead th:first-child, tbody th { padding-inline-start: 12px; }
tbody th button, .string-row code:first-child { color: var(--accent); }
tbody th button { padding-inline: 4px; }
tbody tr:hover, .string-row:hover { background: var(--surface); }
.pair { display: inline-block; min-width: 3ch; text-align: center; }
.pair:nth-child(8) { margin-right: 1ch; }
.ascii { white-space: pre; }
.tone-0 { background: rgba(56, 157, 244, .14); }
.tone-1 { background: rgba(27, 185, 154, .15); }
.tone-2 { background: rgba(178, 121, 238, .16); }
.selected { background: var(--accent); color: rgb(var(--v-theme-surface)); }
.region { padding: 3px 8px; border-radius: 6px; font-size: .84rem; overflow-wrap: anywhere; }
.string-row {
  display: grid;
  grid-template-columns: 11ch minmax(0, 1fr);
  width: 100%;
  gap: 10px;
  padding: 10px 6px;
  text-align: start;
  border-bottom: 1px solid var(--line);
}
.string-row code { white-space: pre-wrap; overflow-wrap: anywhere; }
@container (max-width: 580px) {
  .toolbar { gap: 8px; }
  .toolbar .v-btn, .toolbar .v-btn-toggle { min-height: 44px; }
  .toolbar .v-input { flex-basis: 46%; }
  .toolbar .wide { flex-basis: 100%; }
  table { font-size: .8125rem; }
}
</style>
