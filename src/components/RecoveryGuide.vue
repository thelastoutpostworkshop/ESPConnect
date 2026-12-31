<template>
  <details v-if="steps.length" class="mt-2 text-body-2" data-testid="recovery-guide">
    <summary class="text-button cursor-pointer">
      <v-icon icon="mdi-lifebuoy" size="small" class="me-1" />{{ t('recoveryUx.title') }}
    </summary>
    <ol class="ps-6">
      <li v-for="step in steps" :key="step" class="mt-1">
        {{ t('recoveryUx.' + step, { flash: t('navigation.flash'), apps: t('navigation.apps') }) }}
      </li>
    </ol>
    <v-btn v-if="issue" variant="tonal" size="small" class="mt-3" data-testid="manual-retry" @click="emit('manual')">
      {{ t('recoveryUx.manual') }}
    </v-btn>
  </details>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { StartupFinding } from '../utils/startupCheck';
import { recoverySteps, type ConnectionIssue } from '../utils/recoverySteps';

const props = defineProps<{ issue?: ConnectionIssue | null; findings?: StartupFinding[] }>();
const emit = defineEmits<{ manual: [] }>();
const { t } = useI18n();
const steps = computed(() => recoverySteps(props.issue, props.findings));
</script>
