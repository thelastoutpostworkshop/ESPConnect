<template>
  <v-card variant="tonal" rounded="lg" class="pa-4 mt-4" data-testid="startup-check">
    <div class="d-flex align-center flex-wrap ga-2">
      <v-icon icon="mdi-heart-pulse" aria-hidden="true" />
      <h2 class="text-subtitle-1 font-weight-bold ma-0">{{ t('healthUx.title') }}</h2>
      <v-spacer />
      <v-btn color="primary" variant="tonal" prepend-icon="mdi-magnify" class="startup-action"
        :disabled="blocked || !available || dirty" :loading="checking" @click="emit('check')">
        {{ t('healthUx.check') }}
      </v-btn>
    </div>
    <p class="text-body-2 text-medium-emphasis mt-2 mb-0">
      {{ t(dirty ? 'healthUx.pending' : available ? 'healthUx.hint' : 'healthUx.unavailable') }}
    </p>
    <div role="status">
      <div v-for="item in findings" :key="item.key" class="d-flex align-center ga-2 mt-2 text-body-2">
        <v-icon :color="item.status" size="18" :icon="icons[item.status]" />
        <span>{{ t(item.key, item.params ?? {}) }}</span>
      </div>
    </div>
  </v-card>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { StartupFinding } from '../utils/startupCheck';

defineProps<{ available: boolean; dirty: boolean; blocked: boolean; checking: boolean; findings: StartupFinding[] }>();
const emit = defineEmits<{ check: [] }>();
const { t } = useI18n();
const icons = { success: 'mdi-check-circle-outline', warning: 'mdi-alert-outline', info: 'mdi-information-outline' };
</script>

<style scoped>
.startup-action:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
@container (max-width: 580px) {
  h2 { font-size: 1.125rem; }
  .startup-action { width: 100%; height: auto; min-height: 44px; }
  .startup-action :deep(.v-btn__content) { white-space: normal; }
}
</style>
