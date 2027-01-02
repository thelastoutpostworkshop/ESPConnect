<template>
  <v-dialog v-model="open" max-width="800" scrollable>
    <template #activator="{ props: trigger }">
      <v-btn v-bind="trigger" variant="tonal" prepend-icon="mdi-shield-lock-outline"
        :disabled="disabled || !available" data-testid="sharing-open">
        {{ t('sharingUx.title') }}
      </v-btn>
    </template>
    <v-card v-if="open" class="sharing" :title="t('sharingUx.title')">
      <v-card-text>
        <p class="mb-3">{{ t('sharingUx.hint') }}</p>
        <v-alert type="warning" variant="tonal" density="compact" class="mb-3" data-testid="sharing-warning">
          <p>{{ t('sharingUx.limit') }}</p>
          <p class="mt-1">{{ t('sharingUx.startup') }}</p>
        </v-alert>
        <v-alert v-if="failed" type="error" variant="tonal" density="compact">{{ t('sharingUx.failed') }}</v-alert>
        <template v-if="!verified">
          <h3 class="text-subtitle-1 font-weight-bold">{{ t('sharingUx.select') }}</h3>
          <p v-if="!choices.length">{{ t('sharingUx.none') }}</p>
          <v-checkbox v-for="{ entry, kind } of choices" :key="entry.offset" v-model="selected" multiple
            hide-details color="primary" :value="entry.offset" :disabled="busy" class="part"
            :data-testid="'sharing-select-' + entry.offset">
            <template #label>
              <span>
                <strong><bdi>{{ entry.label }}</bdi></strong> · {{ t('sharingUx.' + kind) }}
                <span class="d-block text-caption">{{ hex(entry.offset) }} · {{ formatBytes(entry.size) }}</span>
              </span>
            </template>
          </v-checkbox>
        </template>
        <template v-else>
          <v-alert type="success" density="compact" variant="tonal" role="status" data-testid="sharing-verified">
            {{ t('sharingUx.verified') }} · <bdi>{{ verified.name }}</bdi> · {{ formatBytes(verified.bytes.length) }}
          </v-alert>
          <h3 class="text-subtitle-1 font-weight-bold mt-3">{{ t('sharingUx.removed') }}</h3>
          <div v-for="{ entry, kind } of removed" :key="entry.offset" class="part summary" data-testid="sharing-removed">
            <span><bdi>{{ entry.label }}</bdi> · {{ t('sharingUx.' + kind) }}</span>
            <small>{{ hex(entry.offset) }} · {{ formatBytes(entry.size) }}</small>
          </div>
        </template>
        <h3 class="text-subtitle-1 font-weight-bold mt-4">{{ t('sharingUx.retained') }}</h3>
        <p class="text-body-2 mb-2">{{ t('sharingUx.retainedHint') }}</p>
        <div v-for="{ entry, kind, empty } of retained" :key="entry.offset" class="part summary" data-testid="sharing-kept">
          <span>
            <bdi>{{ entry.label }}</bdi>
            <template v-if="kind"> · {{ t('sharingUx.' + kind) }}</template>
            <template v-else-if="entry.type === 0"> · {{ t('binaryUx.application') }}</template>
            <template v-if="entry.encrypted"> · {{ t('imageLab.encrypted') }}</template>
            <template v-if="entry.readOnly"> · {{ t('flashFirmware.registerAccess.readOnly') }}</template>
            <template v-if="empty"> · {{ t('hexUx.blank') }}</template>
          </span>
          <small>{{ hex(entry.offset) }} · {{ formatBytes(entry.size) }}</small>
        </div>
      </v-card-text>
      <v-card-actions class="footer flex-wrap">
        <span class="text-body-2" role="status">
          {{ t('editorUx.selected', { count: removed.length }) }}
          <template v-if="total"> · {{ formatBytes(total) }}</template>
        </span>
        <v-spacer />
        <v-btn @click="open = false">{{ t('filesystem.preview.close') }}</v-btn>
        <template v-if="verified">
          <v-btn variant="text" prepend-icon="mdi-arrow-left" @click="verified = undefined">{{ t('transferUx.selection') }}</v-btn>
          <v-btn variant="flat" color="primary" prepend-icon="mdi-download" data-testid="sharing-download"
            @click="emit('download', verified.name, verified.bytes)">{{ t('transferUx.export') }}</v-btn>
        </template>
        <v-btn v-else variant="tonal" color="primary" :loading="busy" :disabled="!total || busy"
          data-testid="sharing-review" @click="verify">{{ t('transferUx.verify') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage, OfflineImage } from '../services/deviceBackend';
import { sharingCopy, sharingRows } from '../utils/imageSharing';
import { complete } from '../utils/imageRebuild';
import { hex } from '../utils/firmware';
import { formatBytes } from '../utils/formatBytes';

const props = defineProps<{
  image: OfflineImage;
  openImage: (file: File) => Promise<LocalImage>;
  disabled?: boolean;
}>();
const emit = defineEmits<{ download: [name: string, bytes: Uint8Array] }>();
const { t } = useI18n();
const open = ref(false);
const selected = ref<number[]>([]);
const busy = ref(false);
const failed = ref(false);
const verified = shallowRef<Awaited<ReturnType<typeof sharingCopy>>>();
const available = computed(() => complete(props.image));
const rows = computed(() => sharingRows(props.image));
const choices = computed(() => rows.value.filter(row => row.eligible));
const removed = computed(() => choices.value.filter(({ entry }) => selected.value.includes(entry.offset)));
const retained = computed(() => rows.value.filter(row => !removed.value.includes(row)));
const total = computed(() => removed.value.reduce((n, row) => n + row.entry.size, 0));

let controller: AbortController | undefined;
function reset() {
  controller?.abort();
  busy.value = failed.value = false;
  verified.value = undefined;
}
watch([() => props.image, () => props.disabled], () => { open.value = false; });
watch(open, () => {
  reset();
  selected.value = [];
});
watch(selected, reset, { deep: true });
onUnmounted(reset);

async function verify() {
  if (busy.value || !total.value || props.disabled) return;
  busy.value = true;
  failed.value = false;
  controller = new AbortController();
  const { signal } = controller;
  try {
    const copy = await sharingCopy(props.image, selected.value, props.openImage, signal);
    if (!signal.aborted) verified.value = copy;
  } catch {
    if (!signal.aborted) failed.value = true;
  } finally {
    if (!signal.aborted) busy.value = false;
  }
}
</script>

<style scoped>
.sharing { overflow-wrap: anywhere; }
.sharing :deep(.v-card-title), .footer :deep(.v-btn__content) { white-space: normal; }
.sharing :deep(.v-label) { opacity: 1; }
.part { border-top: 1px solid rgba(var(--v-theme-on-surface), .12); }
.summary { display: flex; gap: 6px 12px; align-items: center; justify-content: space-between; padding-block: 8px; flex-wrap: wrap; }
.footer .v-btn { margin-inline-start: 0; min-height: 42px; height: auto; max-width: 100%; }
@media (max-width: 560px) {
  .sharing :deep(.v-card-text) { padding: 12px; }
  .footer > span { flex-basis: 100%; }
}
</style>
