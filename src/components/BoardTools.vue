<template>
  <div class="board-tools">
    <v-btn v-for="action in actions" :key="action.value" :data-testid="'quick-' + action.value"
      :color="action.value === 'partitions' ? 'primary' : undefined"
      :variant="action.value === 'partitions' ? 'tonal' : 'outlined'"
      :prepend-icon="action.icon" :disabled="action.disabled" @click="emit('visit', action.value)">
      {{ action.title }}
    </v-btn>
    <template v-if="espstub">
      <v-btn variant="text" class="more" :append-icon="expanded ? 'mdi-chevron-up' : 'mdi-chevron-down'"
        :aria-expanded="expanded" aria-controls="more-board-tools" data-testid="more-tools" @click="expanded = !expanded">
        {{ t('homeUx.more') }}
      </v-btn>
      <div v-show="expanded" id="more-board-tools">
        <v-dialog v-model="benchmark" max-width="480" :persistent="running">
          <template #activator="{ props }">
            <v-btn v-bind="props" variant="text" prepend-icon="mdi-speedometer" :disabled="blocked" data-testid="benchmark-open">
              {{ t('labUx.speed') }}
            </v-btn>
          </template>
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
        <CompareBackups :open-image="openImage" :live="live" @download="(name, data) => emit('download', name, data)" />
      </div>
    </template>
  </div>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { LocalImage } from '../services/deviceBackend';
import type { BoardLayout } from '../utils/backupDiff';
import CompareBackups from './CompareBackups.vue';

const { t } = useI18n();
defineProps<{
  espstub: boolean;
  actions: { value: string; title: string; icon: string; disabled: boolean }[];
  openImage: (file: File) => Promise<LocalImage>;
  live?: BoardLayout;
  blocked: boolean; running: boolean; progress: number;
  results: { link: string; rate: string; duration: string }[]; link: string;
}>();
const emit = defineEmits<{ visit: [tab: string]; download: [name: string, data: Uint8Array]; run: []; stop: [] }>();
const expanded = ref(false);
const benchmark = ref(false);
</script>

<style scoped>
.board-tools, #more-board-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.board-tools .v-btn--outlined { border-color: rgba(var(--v-theme-on-surface), .3); }
.more { margin-inline-start: auto; }
#more-board-tools {
  width: 100%;
  justify-content: flex-end;
  padding: 6px;
  background: rgba(var(--v-theme-on-surface), .045);
  border-radius: 8px;
}
.board-tools :deep(.v-btn:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
@container (max-width: 760px) {
  .board-tools, #more-board-tools {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .board-tools :deep(.v-btn) {
    min-height: 44px;
    height: 100%;
    min-width: 0;
    padding: 6px 10px;
    font-size: .9rem;
  }
  .board-tools :deep(.v-btn__content) { white-space: normal; line-height: 1.3; }
  .more { margin-inline-start: 0; }
  #more-board-tools { grid-column: 1 / -1; }
}
@container (max-width: 355px) {
  .board-tools, #more-board-tools { grid-template-columns: minmax(0, 1fr); }
}
</style>
