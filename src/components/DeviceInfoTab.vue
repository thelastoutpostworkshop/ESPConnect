<template>
  <Transition name="device-info" mode="out-in" appear>
    <DeviceDashboard v-if="chipDetails" :key="deviceKey" :details="chipDetails" :link="link"
      data-testid="device-summary">
      <template #tools><slot name="tools" /></template>
      <template #after-summary><slot name="after-summary" /></template>
    </DeviceDashboard>
    <div v-else class="device-info-empty">
      <slot />
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DeviceDetails } from '../types/device-details';
import DeviceDashboard from './DeviceDashboard.vue';

const { chipDetails, link } = defineProps<{ chipDetails: DeviceDetails | null; link: string }>();
const deviceKey = computed(() => [
  chipDetails?.mac, chipDetails?.name, chipDetails?.facts.find(fact => fact.label === 'Revision')?.value,
].join('|'));
</script>

<style scoped>
.device-info-empty {
  container-type: inline-size;
  max-width: 1200px;
  margin-inline: auto;
}

@media (prefers-reduced-motion: no-preference) {
  .device-info-enter-active, .device-info-leave-active { transition: opacity .18s ease; }
  .device-info-enter-from, .device-info-leave-to { opacity: 0; }
}
</style>
