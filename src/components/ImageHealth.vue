<template>
  <v-card variant="outlined" rounded="lg" data-testid="image-health">
    <v-card-text>
      <h2 class="text-h6">{{ t('imageLab.health') }}</h2>
      <p class="mb-4">{{ t('imageLab.prediction') }}</p>
      <v-progress-linear v-if="!result" indeterminate />
      <template v-else>
        <v-alert v-if="result.conflict" type="error" variant="tonal" class="mb-3">{{ t('imageLab.conflict') }}</v-alert>
        <div class="mb-2">{{ t('navigation.partitions') }} · {{ hex(image.table.tableOffset) }} ·
          {{ t(image.table.checksum === 'valid' ? 'imageUx.checked' : 'imageUx.unchecked') }}</div>
        <div>{{ t('binaryUx.bootloader') }} · {{ result.loader?.target || '—' }} ·
          <strong :class="color(result.bootStatus)">{{ t(result.bootStatus) }}</strong></div>
        <div v-if="result.ota.status !== 'absent'" class="my-3">
          <h3 class="text-subtitle-1 font-weight-bold">{{ t('imageLab.ota') }}</h3>
          <div v-for="(record,i) in image.records" :key="i">
            #{{ i }} · {{ record.state }} · {{ record.sequence === 0xffffffff ? '—' : record.sequence }}
            · CRC32 {{ record.checksum }}
          </div>
          <p>{{ result.ota.status === 'selected' ? t('apps.inspection.selection', {
            slot: result.ota.slotLabel, sequence: result.ota.sequence }) :
            t(result.ota.status === 'no-selection' ? 'apps.inspection.noSelection' : 'apps.inspection.unavailable') }}</p>
        </div>
        <h3 class="text-subtitle-1 font-weight-bold mt-4">{{ t('imageLab.expected') }} ·
          <bdi>{{ result.expected?.label || t('apps.unknown') }}</bdi></h3>
        <div v-for="row in result.apps" :key="row.p.offset" class="d-flex flex-wrap align-center ga-2 py-3 border-t">
          <v-icon v-if="row.p === result.expected" icon="mdi-play-circle-outline" color="primary" />
          <bdi class="text-break">{{ row.p.label }}</bdi>
          <code>{{ hex(row.p.offset) }}</code>
          <span>{{ row.binary?.target }}</span>
          <bdi>{{ row.binary?.project }} {{ row.binary?.version }}</bdi>
          <v-spacer />
          <strong :class="color(row.status)">{{ t(row.status) }}</strong>
        </div>
      </template>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { OfflineImage } from '../services/deviceBackend';
import { imageHealth } from '../utils/imageHealth';
import { hex } from '../utils/firmware';

const { t } = useI18n();
const props = defineProps<{ image: OfflineImage }>();
const result = shallowRef<Awaited<ReturnType<typeof imageHealth>>>();
function color(status: string) {
  if (status === 'binaryUx.valid') return 'text-success';
  return ['binaryUx.invalid', 'binaryUx.incomplete', 'imageLab.wrongRole'].includes(status) ? 'text-error' : 'text-warning';
}
watch(() => props.image, async image => {
  result.value = undefined;
  const check = await imageHealth(image);
  if (image === props.image) result.value = check;
}, { immediate: true });
</script>
