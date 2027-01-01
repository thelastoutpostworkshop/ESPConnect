<template>
  <div class="d-flex flex-wrap align-center ga-2 mt-3" :class="{ 'justify-center': !connected }">
    <v-btn v-if="connected" variant="text" size="small" prepend-icon="mdi-speedometer"
      :disabled="blocked" @click="benchmark = true" data-testid="benchmark-open">
      {{ t('labUx.speed') }}
    </v-btn>
    <CompareBackups :open-image="openImage" />
    <v-dialog v-model="benchmark" max-width="480" :persistent="running">
      <v-card :title="t('labUx.speed')">
        <v-card-text>
          <p>{{ t('labUx.method') }}</p>
          <p class="mt-2 font-weight-bold">{{ link }}</p>
          <v-progress-linear v-if="running" class="my-3" :model-value="progress" :indeterminate="!progress" />
          <div v-for="(item, index) in results" :key="index" data-testid="benchmark-result" class="mt-3">
            {{ item.link }} · {{ item.rate }} KiB/s · {{ item.duration }} s
          </div>
        </v-card-text>
        <v-card-actions>
          <v-btn @click="running ? emit('stop') : benchmark = false">{{ t('dialogs.cancel') }}</v-btn>
          <v-btn color="primary" :loading="running" :disabled="blocked" data-testid="benchmark-run"
            @click="emit('run')">{{ t('labUx.run') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { OfflineImage } from '../services/deviceBackend';
import CompareBackups from './CompareBackups.vue';

const { t } = useI18n();
defineProps<{
  openImage: (file: File) => Promise<OfflineImage>;
  connected: boolean; blocked: boolean; running: boolean; progress: number;
  results: { link: string; rate: string; duration: string }[]; link: string;
}>();
const emit = defineEmits<{ run: []; stop: [] }>();
const benchmark = ref(false);
</script>
