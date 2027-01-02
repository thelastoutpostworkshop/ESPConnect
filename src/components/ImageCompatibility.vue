<template>
  <v-card variant="outlined" rounded="lg" data-testid="image-compatibility">
    <v-card-text>
      <div class="d-flex flex-wrap ga-3 align-center">
        <v-btn variant="tonal" color="primary" prepend-icon="mdi-chip" data-testid="image-check"
          :disabled="!enabled || !!controller" :loading="!!controller" @click="run(false)">
          {{ t('compatUx.check') }}
        </v-btn>
        <v-btn v-if="image.binary.role === 'application'" variant="tonal" prepend-icon="mdi-file-compare"
          data-testid="find-installed" :disabled="!enabled || !!controller" @click="run(true)">
          {{ t('installedUx.find') }}
        </v-btn>
        <v-btn v-if="controller" variant="text" data-testid="image-check-cancel" @click="controller.abort()">
          {{ t('dialogs.cancel') }}
        </v-btn>
        <p class="text-medium-emphasis">{{ t('compatUx.hint') }}</p>
      </div>
      <p v-if="image.binary.role === 'application'" class="mt-2 text-caption text-medium-emphasis">{{ t('installedUx.hint') }}</p>
      <v-progress-linear v-if="controller && comparing" :indeterminate="!progress" :model-value="progress" class="mt-3" />
      <v-alert v-if="failed" type="error" variant="tonal" class="mt-3">{{ t('compatUx.failed') }}</v-alert>
      <div v-if="result" role="status" class="mt-4" data-testid="image-check-result">
        <v-alert variant="tonal" density="compact" :type="result.offsets.length ? 'success' : 'warning'">
          {{ t(result.offsets.length ? 'compatUx.pass' : 'compatUx.blocked', { chip: result.chip }) }}
        </v-alert>
        <div class="checks mt-3">
          <div v-for="row in findings" :key="row.label" class="finding">
            <v-icon :color="row.pass ? 'success' : 'warning'" aria-hidden="true"
              :icon="row.pass ? 'mdi-check-circle-outline' : 'mdi-alert-outline'" />
            <div>
              <strong>{{ t(row.label) }}</strong>
              <span v-if="row.detail" class="ms-2">{{ row.detail }}</span>
              <div v-if="row.pass !== true" class="text-medium-emphasis">
                {{ t(row.pass === false ? 'compatUx.unsuitable' : 'apps.unknown') }}
              </div>
            </div>
          </div>
        </div>
        <p v-if="result.trailing" class="mt-2">{{ t('binaryUx.trailing', { size: result.trailing.toLocaleString(locale) }) }}</p>
        <p v-if="!result.slots.length" class="mt-3">{{ t('apps.alerts.noApplications') }}</p>
        <p v-if="comparing" class="my-2">
          {{ t('installedUx.candidate') }} · <bdi>{{ image.binary.version || t('apps.unknown') }}</bdi>
        </p>
        <div v-for="slot in result.slots" :key="slot.offset" class="slot mt-3">
          <strong><bdi>{{ slot.label }}</bdi></strong>
          <code>{{ hex(slot.offset) }}</code>
          <span>{{ formatBytes(slot.size) }}</span>
          <v-chip :color="slot.status === 'fits' ? 'success' : 'warning'" size="small">
            {{ t('compatUx.' + slot.status) }}
          </v-chip>
          <span v-if="slot.status === 'fits'" class="text-caption">{{ t('overviewUx.room') }} · {{ formatBytes(slot.size - image.bytes.length) ?? '0 B' }}</span>
          <div v-if="comparing" class="d-flex flex-wrap align-center ga-2" :data-testid="'installed-' + slot.offset">
            <v-chip v-if="installed.get(slot.offset)?.selected" size="small">{{ t('installedUx.selected') }}</v-chip>
            <bdi>{{ installed.get(slot.offset)?.version || '—' }}</bdi>
            <strong :class="{ 'text-success': installed.get(slot.offset)?.match === 'identical' }">
              {{ t('installedUx.' + (installed.get(slot.offset)?.match || 'skipped')) }}
            </strong>
          </div>
          <v-btn v-if="canPrepare && result.offsets.includes(slot.offset)" class="ms-auto" variant="tonal" color="primary"
            :disabled="!enabled || !!controller" :data-testid="'image-prepare-' + slot.offset" @click="prepare(slot.offset)">
            {{ t('compatUx.prepare') }}
          </v-btn>
        </div>
        <p v-if="result.offsets.length" class="text-medium-emphasis mt-3">
          {{ canPrepare ? t('compatUx.review') : t('labUx.protect') + ' · ' + t('labUx.protectOn') }}
        </p>
      </div>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { InspectionResult } from '../services/deviceBackend';
import { compareFirmware, type InstalledApp, imageCompatibility, type ExecutableImage, type ImageCompatibility } from '../utils/imageCompatibility';
import { hex } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';

const props = defineProps<{
  image: ExecutableImage;
  check: (signal: AbortSignal) => Promise<InspectionResult>;
  enabled: boolean;
  canPrepare: boolean;
}>();
const emit = defineEmits<{ prepare: [offset: number]; busy: [busy: boolean] }>();
const { t, locale } = useI18n();
const controller = shallowRef<AbortController>();
const result = shallowRef<ImageCompatibility>();
const failed = ref(false);
const comparing = ref(false);
const progress = ref(0);
const installed = shallowRef(new Map<number, InstalledApp>());

function reset() {
  controller.value?.abort();
  result.value = undefined;
  failed.value = false;
}
watch(() => props.image, reset);
onBeforeUnmount(reset);

async function run(compare: boolean) {
  if (!props.enabled || controller.value) return;
  reset();
  comparing.value = compare;
  progress.value = 0;
  installed.value = new Map();
  controller.value = new AbortController();
  const { signal } = controller.value;
  emit('busy', true);
  try {
    const snapshot = await props.check(signal);
    let report: ImageCompatibility;
    try {
      signal.throwIfAborted();
      report = imageCompatibility(props.image, snapshot);
      if (compare) {
        const rows = await compareFirmware(props.image, snapshot, signal, percent => { progress.value = percent; });
        installed.value = new Map(rows.map(row => [row.offset, row]));
      }
    } finally {
      await snapshot.reader?.close();
    }
    if (!signal.aborted) result.value = report;
  } catch (error) {
    const cancelled = error instanceof DOMException && ['AbortError', 'NotFoundError'].includes(error.name);
    failed.value = !signal.aborted && !cancelled;
  } finally {
    controller.value = undefined;
    emit('busy', false);
  }
}

function prepare(offset: number) {
  if (props.enabled && props.canPrepare && !controller.value && result.value?.offsets.includes(offset)) {
    emit('prepare', offset);
  }
}

const revision = (value?: number) => value == null ? '—' : 'v' + Math.floor(value / 100) + '.' + value % 100;
const findings = computed(() => {
  const r = result.value;
  if (!r) return [];
  const { checks } = r;
  const b = props.image.binary;
  const range = revision(r.minimum) + (r.maximum == null ? '+' : ' – ' + revision(r.maximum));
  const security = (pass?: boolean) => pass == null ? '' : t(pass ? 'compatUx.disabled' : 'compatUx.restricted');
  return [
    { label: 'compareUx.target', pass: checks.target, detail: (b.target ?? hex(b.id)) + ' → ' + r.chip },
    { label: 'binaryUx.flashSize', pass: checks.flash, detail: (formatBytes(r.capacity) ?? '—') + ' → ' + (formatBytes(r.flashBytes) ?? '—') },
    { label: 'deviceInfo.facts.labels.revision', pass: checks.revision, detail: range + ' → ' + revision(r.revision) },
    { label: 'compatUx.integrity', pass: checks.integrity, detail: t('binaryUx.' + (r.trailing ? 'unchecked' : b.integrity)) },
    { label: 'binaryUx.application', pass: checks.application, detail: checks.application ? formatBytes(props.image.bytes.length) : t('binaryUx.' + b.role) },
    { label: 'deviceInfo.facts.labels.flashEncryption', pass: checks.encryption, detail: security(checks.encryption) },
    { label: 'deviceInfo.facts.labels.secureBoot', pass: checks.secureBoot, detail: security(checks.secureBoot) },
    { label: 'compatUx.writer', pass: checks.writer, detail: checks.writer ? '' : t('compatUx.unavailable') },
  ];
});
</script>

<style scoped>
.checks { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr)); gap: 12px; }
.finding, .slot { display: flex; align-items: center; gap: 10px; overflow-wrap: anywhere; }
.slot { flex-wrap: wrap; border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity)); padding-top: 12px; }
</style>
