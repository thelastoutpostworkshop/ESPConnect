<template>
  <BoardBanner class="home-banner">
    <div class="welcome">
      <h1>{{ t('homeUx.title') }}</h1>
      <p>{{ t('homeUx.instructions') }}</p>
      <div class="welcome-actions">
        <v-btn color="#1168ce" variant="flat" prepend-icon="mdi-usb" height="44" class="px-6"
          :disabled="busy" aria-describedby="reset-notice" data-testid="welcome-connect" @click="emit('connect')">
          {{ t('actions.connect') }}
        </v-btn>
        <span id="reset-notice">{{ t('homeUx.reset') }}</span>
      </div>
    </div>
  </BoardBanner>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import BoardBanner from './BoardBanner.vue';

defineProps<{ busy: boolean }>();
const emit = defineEmits<{ connect: [] }>();
const { t } = useI18n();
</script>

<style scoped>
.welcome { padding: clamp(22px, 3.4cqi, 38px) 0 clamp(22px, 3.4cqi, 38px) clamp(22px, 3.5cqi, 42px); }
h1 { margin: 0; font-size: clamp(2rem, 4.15cqi, 2.75rem); letter-spacing: -.04em; line-height: 1.12; }
p { margin-block: 14px 24px; max-width: 46ch; font-size: 1.0625rem; line-height: 1.55; opacity: .9; }
.welcome-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; }
.welcome .v-btn:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
#reset-notice { flex: 1 1 15rem; text-wrap: balance; font-size: .875rem; opacity: .82; }
@container (max-width: 570px) {
  .home-banner :deep(.board-art) { width: min(52%, 148px); }
  #reset-notice { flex: none; font-size: .8rem; }
  .welcome { padding: 4px 18px 20px; }
  h1 { font-size: 1.6rem; }
  p { font-size: .95rem; margin: 10px auto 14px; }
  .welcome-actions { flex-direction: column; }
  .welcome-actions .v-btn { width: 100%; }
}
</style>
