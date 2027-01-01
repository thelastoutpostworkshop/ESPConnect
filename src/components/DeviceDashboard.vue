<template>
  <div class="dashboard">
    <header class="board">
      <div class="board-title">
        <v-icon icon="mdi-chip" size="32" class="accent" />
        <h1>{{ details.name || details.description }}</h1>
        <span v-if="revision" class="muted">
          {{ t('deviceInfo.facts.labels.revision') }} {{ revision }}
        </span>
        <div v-if="mac" class="address">
          <span class="muted">{{ t('homeUx.mac') }}</span>
          <span dir="ltr">{{ mac }}</span>
          <v-btn variant="text" size="44" :aria-label="t('homeUx.copyMac')" :title="t('homeUx.copyMac')"
            data-testid="copy-mac" icon @click="copyMac">
            <v-icon size="19" :icon="copyResult === 'copied' ? 'mdi-check' : 'mdi-content-copy'" />
          </v-btn>
        </div>
      </div>
      <dl class="metrics">
        <div>
          <dt>{{ t('homeUx.flash') }}</dt>
          <dd class="summary-value">{{ details.flashSize || t('deviceInfo.unknown') }}</dd>
        </div>
        <div>
          <dt>{{ t('homeUx.crystal') }}</dt>
          <dd class="summary-value">{{ details.crystal || t('deviceInfo.unknown') }}</dd>
        </div>
        <div>
          <dt>{{ t('deviceInfo.facts.labels.connectionInterface') }}</dt>
          <dd class="summary-value">{{ link }}</dd>
        </div>
        <div v-if="wireless">
          <dt>{{ t('homeUx.wireless') }}</dt>
          <dd class="summary-value">{{ wireless }}</dd>
        </div>
      </dl>
    </header>

    <v-alert v-if="restrictions.length" type="warning" variant="tonal" class="my-4"
      :title="t('deviceInfo.facts.groups.security')" data-testid="device-restrictions">
      <div v-for="fact in restrictions" :key="fact.label">{{ factLabel(fact) }} · {{ fact.value }}</div>
    </v-alert>
    <slot name="tools" />
    <slot name="after-summary" />

    <section v-if="groups.length">
      <h2>{{ t('homeUx.hardware') }}</h2>
      <div class="detail-groups">
        <details v-for="group in groups" :key="panelId(group)" class="detail-card"
          :open="openPanels.has(panelId(group))" @toggle="rememberPanel(panelId(group), $event)">
          <summary>
            <v-icon :icon="group.icon" size="22" class="accent" />
            {{ group.titleKey ? t(`deviceInfo.facts.groups.${group.titleKey}`) : group.title }}
            <v-icon icon="mdi-chevron-down" class="chevron" size="20" />
          </summary>
          <div class="detail-body">
            <p v-if="group.titleKey === 'package' && description" class="mb-2 font-weight-bold">{{ description }}</p>
            <dl>
              <div v-for="fact in group.items" :key="fact.label" class="detail-card__item">
                <dt>{{ factLabel(fact) }}</dt>
                <dd class="detail-card__item-value">
                  <a v-if="isUrl(fact.value)" :href="fact.value" target="_blank" rel="noopener noreferrer"
                    :aria-label="factLabel(fact)" class="accent">
                    <v-icon icon="mdi-open-in-new" size="18" />
                  </a>
                  <template v-else>{{ fact.value }}</template>
                </dd>
                <dd v-if="fact.label === 'PWM/LEDC'" class="detail-note">{{ t('deviceInfo.facts.pwmTooltip') }}</dd>
              </div>
            </dl>
            <template v-if="group.titleKey === 'package' && details.features.length">
              <h3>{{ t('deviceInfo.summary.featureSet') }}</h3>
              <ul class="features">
                <li v-for="feature in details.features" :key="feature">{{ feature }}</li>
              </ul>
            </template>
          </div>
        </details>
      </div>
    </section>

    <v-snackbar :model-value="!!copyResult" :timeout="3000" @update:model-value="copyResult = null">
      <span role="status">{{ copyResult ? t(`homeUx.${copyResult}`) : '' }}</span>
    </v-snackbar>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { getFactLabelKey } from '../constants/deviceFacts';
import type { DeviceDetails, DeviceFact, DeviceFactGroup } from '../types/device-details';

const props = defineProps<{ details: DeviceDetails; link: string }>();
const { t } = useI18n();

const panelStorageKey = 'espconnect.hardware-panels.v1';
const panelId = (group: DeviceFactGroup) => group.titleKey ?? group.title;

function loadOpenPanels(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(panelStorageKey) ?? 'null');
    // An empty list means the user deliberately closed every panel.
    if (Array.isArray(saved) && saved.every(id => typeof id === 'string')) return new Set(saved);
  } catch {
    // Use the defaults if storage is unavailable or the saved value is unreadable.
  }
  return new Set(['package', 'embeddedMemory']);
}

const openPanels = ref(loadOpenPanels());

function rememberPanel(id: string, event: Event) {
  const open = (event.currentTarget as HTMLDetailsElement).open;
  // Native details also fires toggle when Vue restores an open panel.
  if (openPanels.value.has(id) === open) return;
  if (open) openPanels.value.add(id);
  else openPanels.value.delete(id);
  try {
    localStorage.setItem(panelStorageKey, JSON.stringify([...openPanels.value]));
  } catch {
    // Keep the panels usable in this view when the browser blocks storage.
  }
}

const factValue = (label: string) => props.details.facts.find(fact => fact.label === label)?.value;
const revision = computed(() => factValue('Revision'));
const description = computed(() => props.details.description !== props.details.name ? props.details.description : '');
const wireless = computed(() => props.details.features
  .filter(feature => /^(?:Wi-?Fi|BT|BLE|Bluetooth|(?:IEEE\s*)?802\.15\.4)\b/i.test(feature))
  .join(' · '));

// Some older chips report features and a description without any package facts.
const groups = computed(() => {
  const { factGroups, features } = props.details;
  if (factGroups.some(group => group.titleKey === 'package') || (!description.value && !features.length)) {
    return factGroups;
  }
  return [{ title: 'package', titleKey: 'package', icon: 'mdi-chip', items: [] }, ...factGroups];
});

// These statuses come from securityInfo.ts. Keep active restrictions visible even when Security is closed.
const restrictions = computed(() => props.details.facts.filter(({ label, value }) => {
  if (label === 'Flash Encryption' || label === 'Secure Boot') return value.startsWith('ENABLED');
  if (label === 'JTAG Protection' || label === 'USB Protection') return value.endsWith('disabled');
  return label === 'Download-Mode Caches';
}));

function factLabel(fact: DeviceFact): string {
  const key = fact.translationKey ?? getFactLabelKey(fact.label);
  return key ? t(`deviceInfo.facts.labels.${key}`) : fact.label;
}

const isUrl = (value: string) => /^https?:\/\//i.test(value);
const mac = computed(() => props.details.mac === 'unknown' ? null : props.details.mac);
const copyResult = ref<'copied' | 'copyFailed' | null>(null);

async function copyMac(): Promise<void> {
  if (!mac.value) return;
  try {
    await navigator.clipboard.writeText(mac.value);
    copyResult.value = 'copied';
  } catch {
    copyResult.value = 'copyFailed';
  }
}
</script>

<style scoped>
.dashboard {
  --line: rgba(var(--v-theme-on-surface), .14);
  --accent: #73bbff;
  container-type: inline-size;
  max-width: 1200px;
  margin-inline: auto;
  overflow-wrap: anywhere;
}

.v-theme--light .dashboard { --accent: #095eab; }
.accent { color: var(--accent); }
.board {
  --base: #0a2039;
  --circuit: url('/assets/images/about_back_dark.png');
  color: #f3f9ff;
  background: linear-gradient(110deg, var(--base) 47%, transparent 130%),
    var(--circuit) center / cover no-repeat, var(--base);
  border: 1px solid #65bdff40;
  border-radius: 14px;
  padding: clamp(16px, 2.3cqi, 24px) clamp(16px, 2.6cqi, 28px);
  margin-bottom: 18px;
}
.v-theme--light .board {
  --base: #edf6ff;
  --circuit: url('/assets/images/about_back_light.png');
  color: #102d4a;
  border-color: #b7d5ed;
}
.board-title, .address, .metrics { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
h1, h2, h3, dd { margin: 0; }
h1 { font-size: clamp(1.4rem, 3cqi, 1.9rem); line-height: 1.2; letter-spacing: -.035em; }
h2 { margin: 26px 0 14px; font-size: 1.3rem; line-height: 1.35; letter-spacing: -.01em; }
h3 { margin-block: 12px 6px; font-size: .9375rem; }
.address { margin-inline-start: auto; font-size: .9375rem; gap: 6px; }
.address [dir] { user-select: all; }
.muted, .metrics dt { font-size: .875rem; opacity: .82; }
.metrics {
  align-items: start;
  margin-block: 14px 0;
  border-top: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  padding-top: 16px;
  gap: 16px 24px;
}
.metrics > div { flex: 1 1 auto; max-width: 36%; }
.summary-value { margin-top: 3px; font-size: 1.08rem; font-weight: 700; }
.detail-groups { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 12px; }
.detail-card {
  background: rgba(var(--v-theme-on-surface), .035);
  border: 1px solid var(--line);
  border-radius: 9px;
  container-type: inline-size;
}
summary {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  cursor: pointer;
  font-size: 1rem;
  font-weight: 550;
  border-radius: inherit;
  list-style: none;
}
summary::-webkit-details-marker { display: none; }
summary:hover { background: rgba(var(--v-theme-on-surface), .06); }
summary:focus-visible, .dashboard :is(a, .v-btn):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.chevron { margin-inline-start: auto; }
details[open] .chevron { transform: rotate(180deg); }
.detail-body dl { margin: 0; }
.detail-body { padding: 0 16px 14px; font-size: .9rem; }
.detail-card__item {
  display: grid;
  grid-template-columns: 2fr 3fr;
  gap: 6px 14px;
  align-items: center;
  padding-block: 10px;
  border-top: 1px solid var(--line);
}
.detail-card__item dt, .detail-note { color: rgba(var(--v-theme-on-surface), .8); }
.detail-card__item-value { text-align: end; font-weight: 550; }
.detail-card__item-value a { display: inline-grid; place-items: center; width: 44px; height: 44px; }
.detail-note { grid-column: 1 / -1; }
.features { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.features li { padding: 4px 9px; border: 1px solid var(--line); border-radius: 8px; }

@container (max-width: 735px) {
  .detail-groups { grid-template-columns: minmax(0, 1fr); }
  .metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .metrics > div { max-width: none; }
  .summary-value { font-size: 1rem; }
}
@container (max-width: 580px) {
  .address { width: 100%; margin: 0; }
  .board-title { gap: 4px 8px; }
  .detail-groups { gap: 8px; }
  summary { padding: 14px 12px; }
  .metrics { margin-top: 8px; }
  h2 { font-size: 1.125rem; }
}
@container (max-width: 360px) {
  .detail-card__item { grid-template-columns: minmax(0, 1fr); }
  .detail-card__item-value { text-align: start; }
  .detail-card__item:has(a) { grid-template-columns: 1fr auto; }
}
</style>
