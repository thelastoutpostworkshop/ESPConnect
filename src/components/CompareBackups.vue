<template>
  <v-dialog v-model="open" max-width="720" scrollable>
    <template #activator="{ props }">
      <slot name="activator" :props="props">
        <v-btn v-bind="props" variant="text" size="small" prepend-icon="mdi-file-compare" data-testid="compare-backups">
          {{ t('labUx.compare') }}
        </v-btn>
      </slot>
    </template>
    <v-card :title="t('labUx.compare')">
      <v-card-text>
        <p class="mb-3">{{ t('imageUx.hint') }}</p>
        <v-row density="compact">
          <v-col v-for="n in 2" :key="n" cols="12" sm="6">
            <v-file-input :label="t('labUx.backup', { n })" accept=".bin" variant="outlined" density="compact"
              :data-testid="'backup-' + n" :disabled="busy" @update:model-value="select(n - 1, $event)" />
          </v-col>
        </v-row>
        <v-alert v-if="error" type="error" variant="tonal">{{ t('imageUx.invalid') }}</v-alert>
        <div v-if="result" role="status" data-testid="backup-diff">
          <v-alert :type="result.identical ? 'success' : 'info'" variant="tonal">
            {{ t(result.identical ? 'labUx.same' : 'labUx.different') }}
          </v-alert>
          <div v-for="row in result.rows" :key="row.offset" class="mt-3">
            <strong>0x{{ row.offset.toString(16) }} · <bdi>{{ row.name }}</bdi></strong>
            <v-chip class="ms-2" size="small" :color="row.change === 'unchanged' ? undefined : 'primary'">
              {{ t('labUx.' + row.change) }}
            </v-chip>
            <p v-if="row.incomplete">{{ t('labUx.incomplete') }}</p>
            <div v-if="row.files" class="ms-4 mt-1 text-body-2">
              <span v-if="!row.files.length">{{ t('labUx.sameFiles') }}</span>
              <v-virtual-scroll v-else :items="row.files" :max-height="200">
                <template #default="{ item }">
                  <div class="text-break">{{ t('labUx.' + item.change) }} · <bdi>{{ item.path }}</bdi></div>
                </template>
              </v-virtual-scroll>
            </div>
          </div>
        </div>
      </v-card-text>
      <v-card-actions>
        <v-btn @click="open = false">{{ t('dialogs.cancel') }}</v-btn>
        <v-btn color="primary" :loading="busy" :disabled="!files[0] || !files[1]" @click="compare">
          {{ t('labUx.compare') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
<script setup lang="ts">
import { ref, shallowRef, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import type { OfflineImage } from '../services/deviceBackend';
import { compareBackups } from '../utils/backupDiff';

const { openImage } = defineProps<{ openImage: (file: File) => Promise<OfflineImage> }>();
const { t } = useI18n();
const open = ref(false);
const busy = ref(false);
const error = ref(false);
const files = ref<(File | undefined)[]>([]);
const result = shallowRef<Awaited<ReturnType<typeof compareBackups>>>();
let controller: AbortController | undefined;

function select(index: number, input: File | File[] | null) {
  files.value[index] = Array.isArray(input) ? input[0] : input ?? undefined;
  result.value = undefined;
  error.value = false;
}

function clear() {
  controller?.abort();
  busy.value = error.value = false;
  result.value = undefined;
  files.value = [];
}
watch(open, value => { if (!value) clear(); });
onBeforeUnmount(clear);

async function compare() {
  const [a, b] = files.value;
  if (!a || !b || busy.value) return;
  controller = new AbortController();
  const { signal } = controller;
  busy.value = true;
  error.value = false;
  const images: OfflineImage[] = [];
  try {
    for (const file of [a, b]) {
      images.push(await openImage(file));
      signal.throwIfAborted();
    }
    const diff = await compareBackups(images[0], images[1], signal);
    if (!signal.aborted) result.value = diff;
  } catch {
    if (!signal.aborted) error.value = true;
  } finally {
    for (const image of images) await image.reader.close();
    if (!signal.aborted) busy.value = false;
  }
}
</script>
