<template>
  <footer>
    <details data-testid="connection-help">
      <summary>
        <v-icon size="21" icon="mdi-help-circle-outline" />
        {{ t('homeUx.help') }}
        <v-icon size="18" icon="mdi-chevron-down" />
      </summary>
      <ul>
        <li>{{ t('homeUx.cable') }}</li>
        <li>{{ t('recoveryUx.port') }}</li>
        <li>{{ t('homeUx.driver') }}</li>
        <li>{{ t('homeUx.browser') }}</li>
      </ul>
    </details>
    <a :href="TUTORIAL_URL" target="_blank" rel="noopener noreferrer">
      <v-icon size="20" icon="mdi-play-circle-outline" />{{ t('about.tutorial') }}
    </a>
  </footer>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { TUTORIAL_URL } from '../constants/app';

const { t } = useI18n();
</script>

<style scoped>
footer {
  --accent: #7ac2ff;
  display: flex;
  flex-wrap: wrap;
  align-items: start;
  justify-content: space-between;
  gap: 0 14px;
  margin: 25px 2px 0;
  padding-top: 10px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), .14);
  font-size: .95rem;
}
.v-theme--light footer { --accent: #095eab; }
details { flex: 1 1 60%; }
summary, a {
  display: flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  min-height: 44px;
  cursor: pointer;
  list-style: none;
  border-radius: 4px;
}
summary::-webkit-details-marker { display: none; }
details[open] summary .v-icon:last-child { transform: rotate(180deg); }
summary:hover, a { color: var(--accent); }
a { text-decoration: none; }
a:hover { text-decoration: underline; }
summary:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
ul { color: rgba(var(--v-theme-on-surface), .82); padding-inline-start: 28px; }
li { margin-block: 6px; line-height: 1.5; }
@container (max-width: 570px) {
  footer { margin-top: 18px; padding-top: 6px; font-size: .9rem; }
  details { flex: 1 1 auto; }
  details[open] { flex-basis: 100%; }
}
</style>
