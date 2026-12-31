<template>
  <div class="d-flex flex-wrap align-center ga-2 mt-3">
    <v-btn variant="tonal" prepend-icon="mdi-tune" size="small" @click="show" :disabled="busy"
      data-testid="board-settings">
      <bdi>{{ current?.name || t('labUx.settings') }}</bdi>
    </v-btn>
    <v-btn v-if="connected" variant="text" size="small" prepend-icon="mdi-speedometer"
      :disabled="blocked || busy" @click="benchmark = true" data-testid="benchmark-open">
      {{ t('labUx.speed') }}
    </v-btn>
    <CompareBackups :open-image="openImage" />
    <v-dialog v-model="open" max-width="500">
      <v-card :title="t('labUx.settings')">
        <v-card-text>
          <v-select v-if="!connected && profiles.length" :items="options" item-title="name" item-value="id"
            :label="t('labUx.profiles')" @update:model-value="pick" variant="outlined" data-testid="profile-picker" />
          <v-text-field v-if="id" v-model="name" maxlength="40" counter="40" variant="outlined"
            :label="t('labUx.nickname')" data-testid="profile-name" />
          <p v-if="id" class="mb-4 text-body-2">{{ t('labUx.privacy') }}</p>
          <v-select v-model="rate" :items="rates" :label="t('forms.baudRate')" variant="outlined" />
          <v-checkbox v-model="assisted" :label="t('labUx.manual')" hide-details density="compact"
            data-testid="profile-manual" />
          <v-checkbox v-model="protectedMode" :label="t('labUx.protect')" hide-details density="compact"
            data-testid="profile-protect" />
          <p class="text-body-2 mt-2">{{ t('labUx.protection') }}</p>
          <v-alert v-if="error" type="warning" variant="tonal" class="mt-3">{{ t('labUx.storage') }}</v-alert>
        </v-card-text>
        <v-card-actions class="flex-wrap">
          <v-btn v-if="current || selected" color="error" @click="forget">{{ t('labUx.forget') }}</v-btn>
          <v-spacer />
          <v-btn @click="open = false">{{ t('dialogs.cancel') }}</v-btn>
          <v-btn color="primary" :disabled="busy" @click="apply" data-testid="profile-apply">{{ t('labUx.apply') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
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
          <v-btn color="primary" :loading="running" :disabled="blocked || busy" data-testid="benchmark-run"
            @click="emit('run')">{{ t('labUx.run') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { OfflineImage } from '../services/deviceBackend';
import CompareBackups from './CompareBackups.vue';
import { storeProfiles, type BoardProfile } from '../utils/boardProfiles';

const { t } = useI18n();
const props = defineProps<{
  openImage: (file: File) => Promise<OfflineImage>;
  profiles: BoardProfile[]; id: string; connected: boolean; baud: number; rates: readonly number[];
  manual: boolean; protect: boolean; busy: boolean; blocked: boolean; running: boolean; progress: number;
  results: { link: string; rate: string; duration: string }[]; link: string;
}>();
const emit = defineEmits<{
  settings: [baud: number, manual: boolean, protect: boolean];
  profiles: [profiles: BoardProfile[]];
  run: []; stop: [];
}>();
const open = ref(false);
const benchmark = ref(false);
const name = ref('');
const selected = ref('');
const error = ref(false);
const rate = ref(0);
const assisted = ref(false);
const protectedMode = ref(false);
const current = computed(() => props.profiles.find(item => item.id === props.id));
const options = computed(() => props.profiles.map(p => ({ ...p, name: p.name + ' · ' + p.id.slice(-4) })));

function show() {
  name.value = current.value?.name ?? '';
  rate.value = props.baud;
  assisted.value = props.manual;
  protectedMode.value = props.protect;
  selected.value = '';
  error.value = false;
  open.value = true;
}
function pick(id: string) {
  const profile = props.profiles.find(p => p.id === id);
  if (!profile) return;
  selected.value = id;
  rate.value = profile.baud;
  assisted.value = profile.manual;
}
function update(profiles: BoardProfile[]) {
  error.value = !storeProfiles(profiles);
  if (error.value) return false;
  emit('profiles', profiles);
  return true;
}
function forget() {
  const id = current.value?.id ?? selected.value;
  if (update(props.profiles.filter(p => p.id !== id))) open.value = false;
}
function apply() {
  if (props.busy || !props.rates.includes(rate.value)) return;
  emit('settings', rate.value, assisted.value, protectedMode.value);
  if (props.id && name.value.trim()) {
    const profile = { id: props.id, name: name.value.trim(), baud: rate.value, manual: assisted.value };
    if (!update([...props.profiles.filter(p => p.id !== props.id), profile])) return;
  }
  open.value = false;
}
</script>
