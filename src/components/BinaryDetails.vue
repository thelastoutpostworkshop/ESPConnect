<template>
  <v-card variant="flat" class="border" rounded="lg" data-testid="binary-details">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <v-icon size="32" color="primary" :icon="binary.role === 'bootloader' ? 'mdi-chip' : 'mdi-file-code-outline'" />
      <div class="flex-grow-1">
        <h2 class="text-h6">{{ t('binaryUx.' + binary.role) }}</h2>
        <span class="text-body-2 text-medium-emphasis">
          {{ binary.target || t('apps.unknown') }} · {{ t('sessionLog.chipId', { chipId: binary.id }) }}
        </span>
      </div>
      <v-chip :color="statusColor" variant="tonal" data-testid="binary-integrity"
        :prepend-icon="binary.integrity === 'valid' ? 'mdi-check-circle-outline' : 'mdi-alert-outline'">
        {{ t('binaryUx.' + binary.integrity) }}
      </v-chip>
    </div>
    <v-divider />
    <v-card-text>
      <v-alert v-if="binary.role === 'generic'" class="mb-4" type="info" variant="tonal" density="compact">
        {{ t('binaryUx.ambiguous') }}
      </v-alert>
      <dl class="binary-fields">
        <div v-for="item in fields" :key="item.key">
          <dt class="text-caption text-medium-emphasis">{{ t(item.key) }}</dt>
          <dd class="font-weight-medium text-break"><bdi>{{ item.value || '—' }}</bdi></dd>
        </div>
      </dl>
      <v-sheet rounded="lg" class="mt-5 pa-3 text-body-2" color="surface-light">
        <div class="d-flex align-center flex-wrap ga-3">
          <span>{{ t('binaryUx.checksum') }} · {{ byteHex(binary.checksum) }}
            <strong>{{ t(binary.checksumOk ? 'binaryUx.match' : 'binaryUx.mismatch') }}</strong>
          </span>
          <span>SHA-256 · <strong>{{ t('binaryUx.' + digestStatus) }}</strong></span>
          <span v-if="!binary.paddingOk">{{ t('binaryUx.padding') }}</span>
        </div>
        <code v-if="binary.appendedDigest" class="digest d-block mt-1">{{ binary.appendedDigest }}</code>
        <p v-if="size > binary.imageBytes" class="mt-1">
          {{ t('binaryUx.trailing', { size: (size - binary.imageBytes).toLocaleString(locale) }) }}
        </p>
      </v-sheet>
      <h3 class="mt-5 mb-1 text-subtitle-1 font-weight-bold">{{ t('apps.details.segments') }} · {{ binary.count }}</h3>
      <v-table density="compact" class="binary-segments">
        <thead>
          <tr>
            <th>#</th>
            <th>{{ t('binaryUx.fileOffset') }}</th>
            <th>{{ t('binaryUx.address') }}</th>
            <th class="text-end">{{ t('partitions.table.size') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(segment, i) in binary.segments" :key="segment.offset">
            <td>{{ i }}</td>
            <td><code>{{ hex(segment.offset) }}</code></td>
            <td><code>{{ hex(segment.address) }}</code></td>
            <td class="text-end">{{ segment.length.toLocaleString(locale) }} B</td>
          </tr>
        </tbody>
      </v-table>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { EspBinary } from '../utils/espBinary';
import { hex } from '../utils/firmware';

const props = defineProps<{ binary: EspBinary; size: number }>();
const { t, locale } = useI18n();
const byteHex = (value: number) => '0x' + value.toString(16).toUpperCase().padStart(2, '0');
const statusColor = computed(() => ({ valid: 'success', invalid: 'error', unchecked: 'warning' })[props.binary.integrity]);
const digestStatus = computed(() => {
  const { sha256 } = props.binary;
  return sha256 === 'valid' ? 'match' : sha256 === 'invalid' ? 'mismatch' : sha256;
});
const fields = computed(() => {
  const b = props.binary;
  const list = [];
  if (b.role !== 'generic') {
    if (b.role === 'application') list.push({ key: 'apps.details.project', value: b.project });
    list.push({ key: 'apps.details.version', value: b.version }, { key: 'apps.details.built', value: b.built },
      { key: 'apps.details.core', value: b.idf });
  }
  list.push(
    { key: 'apps.details.entry', value: hex(b.entry) },
    { key: 'binaryUx.flashMode', value: b.mode },
    { key: 'binaryUx.frequency', value: b.frequency ? b.frequency + ' MHz' : '' },
    { key: 'binaryUx.flashSize', value: b.sizeMiB ? b.sizeMiB + ' MiB' : '' },
  );
  return list;
});
</script>

<style scoped>
.binary-fields {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px 16px;
}
.binary-fields dd { margin: 0; }
.digest { overflow-wrap: anywhere; user-select: all; }
.binary-segments { font-variant-numeric: tabular-nums; }
.binary-segments :deep(td) { white-space: nowrap; }
@media (max-width: 960px) {
  .binary-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 600px) {
  .binary-segments :deep(:is(th, td)) {
    padding-inline: 4px !important;
    font-size: 0.775rem;
  }
}
</style>
