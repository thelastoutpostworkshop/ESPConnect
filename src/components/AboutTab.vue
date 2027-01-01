<template>
  <article class="about-tab" :aria-label="t('about.title')">
    <header class="about-banner">
      <div class="about-intro">
        <div class="about-brand">
          <img :src="base + 'favicon.svg'" width="44" height="44" alt="" />
          <h1>{{ t('app.title') }}</h1>
          <span class="about-version">{{ t('about.version', { version: APP_VERSION }) }}</span>
        </div>
        <p>{{ t('about.intro') }}</p>
        <div class="about-actions">
          <v-btn variant="flat" color="#1168ce" prepend-icon="mdi-play-circle-outline" :href="TUTORIAL_URL"
            target="_blank" rel="noopener noreferrer">{{ t('about.tutorial') }}</v-btn>
          <v-btn variant="outlined" prepend-icon="mdi-github" :href="PROJECT_URL" target="_blank"
            rel="noopener noreferrer">{{ t('about.github') }}</v-btn>
        </div>
      </div>
      <img class="about-board" :src="base + 'assets/images/esp32-board.svg'" width="432" height="282" alt="" />
    </header>

    <div class="features">
      <section v-for="item in features" :key="item.name" :class="item.name">
        <v-icon :icon="item.icon" size="28" />
        <h2>{{ t('about.' + item.name + '.title') }}</h2>
        <p>{{ t('about.' + item.name + '.body') }}</p>
      </section>
    </div>

    <div class="safeguards">
      <section v-for="item in safeguards" :key="item.name">
        <v-icon :icon="item.icon" size="24" />
        <div>
          <h2>{{ t('about.' + item.name + '.title') }}</h2>
          <p>{{ t('about.' + item.name + '.body') }}</p>
        </div>
      </section>
    </div>

    <footer>
      <span>{{ t('about.credit', { author }) }}</span>
      <span v-if="espstub" class="engine">
        <v-icon icon="mdi-chip" size="18" class="me-1" />{{ t('about.engine') }}
      </span>
    </footer>
  </article>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { author } from '../../package.json';
import { APP_VERSION, PROJECT_URL, TUTORIAL_URL } from '../constants/app';

defineProps<{ espstub: boolean }>();
const { t } = useI18n();
const base = import.meta.env.BASE_URL;
const features = [
  { name: 'inspection', icon: 'mdi-chip' },
  { name: 'filesystems', icon: 'mdi-folder-open-outline' },
  { name: 'firmware', icon: 'mdi-console' },
];
const safeguards = [
  { name: 'safety', icon: 'mdi-shield-check-outline' },
  { name: 'privacy', icon: 'mdi-lock-outline' },
];
</script>

<style scoped>
.about-tab {
  --line: rgba(var(--v-theme-on-surface), .14);
  --muted: rgba(var(--v-theme-on-surface), .78);
  --accent: #72bdff;
  --teal: #59d7c3;
  --amber: #ffc16b;
  container-type: inline-size;
  max-width: 1200px;
  margin-inline: auto;
}

.v-theme--light .about-tab {
  --accent: #095eab;
  --teal: #007a6b;
  --amber: #a25100;
}

.about-banner {
  --base: #0a2039;
  --glow: #066daa60;
  --circuit: url('/assets/images/about_back_dark.png');
  background: radial-gradient(ellipse 38% 100% at 78% 48%, var(--glow), transparent),
    linear-gradient(90deg, var(--base) 39%, transparent 86%),
    var(--circuit) 165% center / 77% auto no-repeat, var(--base);
  color: #f3f9ff;
  border: 1px solid #65bdff40;
  border-radius: 14px;
  display: grid;
  grid-template-columns: 58% 42%;
  align-items: center;
  overflow: hidden;
}

.v-theme--light .about-banner {
  --base: #edf6ff;
  --glow: #55bcff2e;
  --circuit: url('/assets/images/about_back_light.png');
  color: #102d4a;
  border-color: #b7d5ed;
}

.about-intro { padding: clamp(22px, 3.2cqi, 38px) 0 clamp(22px, 3.2cqi, 38px) clamp(22px, 3.5cqi, 42px); }
.about-brand, .about-actions, footer { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.about-brand img { border-radius: 10px; }
h1, h2, p { margin: 0; }
h1 { font-size: clamp(2rem, 4.4cqi, 3rem); font-weight: 700; line-height: 1.12; letter-spacing: -.045em; }
.about-version {
  padding: 3px 9px;
  font-size: .8125rem;
  font-weight: 600;
  border-radius: 6px;
  color: var(--accent);
  background-color: color-mix(in srgb, currentColor 10%, transparent);
  border: 1px solid color-mix(in srgb, currentColor 35%, transparent);
}
.about-intro p { max-width: 49ch; margin-block: 16px 22px; font-size: 1.0625rem; line-height: 1.5; opacity: .89; }
.about-actions .v-btn { font-weight: 550; text-transform: none; letter-spacing: normal; min-height: 40px; }
.about-actions .v-btn--outlined { border-color: color-mix(in srgb, currentColor 42%, transparent); }
.about-board {
  justify-self: center;
  width: 97%;
  height: auto;
  max-width: 380px;
  margin-inline-end: 7%;
  filter: drop-shadow(0 10px 7px #020b1870);
}

.features, .safeguards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.features { margin-block: clamp(24px, 3cqi, 36px); }
section { padding-inline: clamp(16px, 2.6cqi, 32px); }
section + section { border-inline-start: 1px solid var(--line); }
.features .v-icon { color: var(--accent); }
.filesystems .v-icon { color: var(--teal); }
.firmware .v-icon { color: var(--amber); }
h2 { font-weight: 600; font-size: 1.125rem; line-height: 1.32; margin-block: 12px 6px; }
section p { line-height: 1.55; font-size: .9375rem; color: var(--muted); }
.safeguards {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-radius: 10px;
  padding-block: 20px;
  background-color: rgba(var(--v-theme-on-surface), .055);
}
.safeguards section { display: flex; gap: 14px; }
.safeguards .v-icon { color: var(--teal); }
.safeguards h2 { margin-block: 1px 5px; font-size: 1rem; }
.safeguards p { font-size: .875rem; }
footer { margin: 20px 4px 0; gap: 8px 24px; color: var(--muted); justify-content: space-between; font-size: .875rem; }
footer .engine { color: var(--accent); font-weight: 500; }
footer span { text-wrap: balance; }

@container (max-width: 740px) {
  .about-banner { grid-template-columns: 62% 38%; }
  .about-brand { gap: 8px; }
  .about-brand img { width: 34px; height: 34px; border-radius: 8px; }
  .about-intro p { font-size: 1rem; }
  .features, .safeguards { grid-template-columns: 1fr; }
  .features { gap: 20px; }
  .features section { display: grid; grid-template-columns: 26px 1fr; column-gap: 14px; align-items: center; }
  h2 { margin-block: 0; }
  .features p { grid-column: 2; margin-top: 4px; }
  .safeguards { gap: 16px; }
  section + section { border: none; }
}

@container (max-width: 570px) {
  .about-banner {
    grid-template-columns: 1fr;
    text-align: center;
    background: radial-gradient(ellipse 65% 40% at 50% 20%, var(--glow), transparent),
      linear-gradient(0deg, var(--base) 53%, transparent 100%),
      var(--circuit) center 98% / cover no-repeat, var(--base);
  }
  .about-board { grid-row: 1; width: min(52%, 204px); margin: 6px auto 0; }
  .about-intro { padding: 5px 14px 22px; }
  .about-brand, .about-actions, footer { justify-content: center; text-align: center; gap: 8px; }
  h1 { font-size: clamp(1.5rem, 8cqi, 2rem); }
  .about-intro p { margin: 12px auto 18px; font-size: .9375rem; }
  .about-actions .v-btn { padding-inline: 12px; font-size: .875rem; }
  section { padding-inline: 12px; }
}
</style>
