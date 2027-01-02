import { createI18n } from 'vue-i18n';
import en from '../locales/en';
import fr from '../locales/fr';
import zh from '../locales/zh';
import tr from '../locales/tr';
import de from '../locales/de';
import cs from '../locales/cs';
import es from '../locales/es';
import vi from '../locales/vi';
import { en as vuetifyEn, fr as vuetifyFr, zhHans as vuetifyZhHans, tr as vuetifyTr, de as vuetifyDe, cs as vuetifyCs, es as vuetifyEs, vi as vuetifyVi } from 'vuetify/locale';

import { overviewUx } from '../locales/overviewUx';
import { installedUx } from '../locales/installedUx';
import { impactUx } from '../locales/impactUx';
import { replacementUx } from '../locales/replacementUx';
import { transferUx } from '../locales/transferUx';
import { recoveryScanUx } from '../locales/recoveryScanUx';
import { diffUx } from '../locales/diffUx';
import { sharingUx } from '../locales/sharingUx';
import { segmentUx } from '../locales/segmentUx';
import { contentsUx } from '../locales/contentsUx';
import { homeUx } from '../locales/homeUx';
import { imageLab } from '../locales/imageLab';
import { hexUx } from '../locales/hexUx';
import { compareUx } from '../locales/compareUx';
import { rebuildUx } from '../locales/rebuildUx';
import { builderUx } from '../locales/builderUx';
import { compatUx } from '../locales/compatUx';
import { exportUx } from '../locales/exportUx';
import { boardUx } from '../locales/boardUx';
import { flashUx } from '../locales/flashUx';
import { backupUx } from '../locales/backupUx';
import { filesUx } from '../locales/filesUx';
import { monitorUx } from '../locales/monitorUx';
import { healthUx } from '../locales/healthUx';
import { reportUx } from '../locales/reportUx';
import { imageUx } from '../locales/imageUx';
import { firmwareUx } from '../locales/firmwareUx';
import { editorUx } from '../locales/editorUx';
import { labUx } from '../locales/labUx';
import { recoveryUx } from '../locales/recoveryUx';
import { serialUx } from '../locales/serialUx';
import { binaryUx } from '../locales/binaryUx';
import { previewUx } from '../locales/previewUx';
import { volumeTools } from '../locales/volumeTools';
const STORAGE_KEY = 'espconnect-language';
export const supportedLocales = ['en', 'fr', 'zh', 'tr', 'de', 'cs', 'es', 'vi'] as const;
export type SupportedLocale = (typeof supportedLocales)[number];

function normalizeLocale(value: unknown): SupportedLocale {
  if (typeof value !== 'string') {
    return 'en';
  }

  const normalized = value.toLowerCase();
  return supportedLocales.includes(normalized as SupportedLocale)
    ? (normalized as SupportedLocale)
    : 'en';
}

function getBrowserLocale(): SupportedLocale {
  if (typeof navigator === 'undefined') {
    return 'en';
  }

  const locales = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const locale of locales) {
    if (typeof locale !== 'string' || !locale) {
      continue;
    }
    const lang = locale.substring(0, 2).toLowerCase();
    if (supportedLocales.includes(lang as SupportedLocale)) {
      return lang as SupportedLocale;
    }
  }

  return 'en';
}

function readStoredLocale(): SupportedLocale {
  if (typeof window !== 'undefined' && window.localStorage) {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return normalizeLocale(stored);
    }
  }
  return getBrowserLocale();
}

const locale = readStoredLocale();

export const i18n = createI18n({
  legacy: false,
  locale: locale as string,
  fallbackLocale: 'en',
  messages: {
    en: {
      overviewUx: overviewUx.en,
      installedUx: installedUx.en,
      impactUx: impactUx.en,
      replacementUx: replacementUx.en,
      transferUx: transferUx.en,
      recoveryScanUx: recoveryScanUx.en,
      diffUx: diffUx.en,
      sharingUx: sharingUx.en,
      segmentUx: segmentUx.en,
      contentsUx: contentsUx.en,
      homeUx: homeUx.en,
      imageLab: imageLab.en,
      hexUx: hexUx.en,
      compareUx: compareUx.en,
      rebuildUx: rebuildUx.en,
      builderUx: builderUx.en,
      compatUx: compatUx.en,
      exportUx: exportUx.en,
      boardUx: boardUx.en,
      flashUx: flashUx.en,
      backupUx: backupUx.en,
      filesUx: filesUx.en,
      monitorUx: monitorUx.en,
      healthUx: healthUx.en,
      reportUx: reportUx.en,
      imageUx: imageUx.en,
      firmwareUx: firmwareUx.en,
      editorUx: editorUx.en,
      labUx: labUx.en,
      recoveryUx: recoveryUx.en,
      serialUx: serialUx.en,
      binaryUx: binaryUx.en,
      previewUx: previewUx.en,
      volumeTools: volumeTools.en,
      ...en,
      $vuetify: vuetifyEn,
    },
    fr: {
      overviewUx: overviewUx.fr,
      installedUx: installedUx.fr,
      impactUx: impactUx.fr,
      replacementUx: replacementUx.fr,
      transferUx: transferUx.fr,
      recoveryScanUx: recoveryScanUx.fr,
      diffUx: diffUx.fr,
      sharingUx: sharingUx.fr,
      segmentUx: segmentUx.fr,
      contentsUx: contentsUx.fr,
      homeUx: homeUx.fr,
      imageLab: imageLab.fr,
      hexUx: hexUx.fr,
      compareUx: compareUx.fr,
      rebuildUx: rebuildUx.fr,
      builderUx: builderUx.fr,
      compatUx: compatUx.fr,
      exportUx: exportUx.fr,
      boardUx: boardUx.fr,
      flashUx: flashUx.fr,
      backupUx: backupUx.fr,
      filesUx: filesUx.fr,
      monitorUx: monitorUx.fr,
      healthUx: healthUx.fr,
      reportUx: reportUx.fr,
      imageUx: imageUx.fr,
      firmwareUx: firmwareUx.fr,
      editorUx: editorUx.fr,
      labUx: labUx.fr,
      recoveryUx: recoveryUx.fr,
      serialUx: serialUx.fr,
      binaryUx: binaryUx.fr,
      previewUx: previewUx.fr,
      volumeTools: volumeTools.fr,
      ...fr,
      $vuetify: vuetifyFr,
    },
    zh: {
      overviewUx: overviewUx.zh,
      installedUx: installedUx.zh,
      impactUx: impactUx.zh,
      replacementUx: replacementUx.zh,
      transferUx: transferUx.zh,
      recoveryScanUx: recoveryScanUx.zh,
      diffUx: diffUx.zh,
      sharingUx: sharingUx.zh,
      segmentUx: segmentUx.zh,
      contentsUx: contentsUx.zh,
      homeUx: homeUx.zh,
      imageLab: imageLab.zh,
      hexUx: hexUx.zh,
      compareUx: compareUx.zh,
      rebuildUx: rebuildUx.zh,
      builderUx: builderUx.zh,
      compatUx: compatUx.zh,
      exportUx: exportUx.zh,
      boardUx: boardUx.zh,
      flashUx: flashUx.zh,
      backupUx: backupUx.zh,
      filesUx: filesUx.zh,
      monitorUx: monitorUx.zh,
      healthUx: healthUx.zh,
      reportUx: reportUx.zh,
      imageUx: imageUx.zh,
      firmwareUx: firmwareUx.zh,
      editorUx: editorUx.zh,
      labUx: labUx.zh,
      recoveryUx: recoveryUx.zh,
      serialUx: serialUx.zh,
      binaryUx: binaryUx.zh,
      previewUx: previewUx.zh,
      volumeTools: volumeTools.zh,
      ...zh,
      $vuetify: vuetifyZhHans,
    },
    tr: {
      overviewUx: overviewUx.tr,
      installedUx: installedUx.tr,
      impactUx: impactUx.tr,
      replacementUx: replacementUx.tr,
      transferUx: transferUx.tr,
      recoveryScanUx: recoveryScanUx.tr,
      diffUx: diffUx.tr,
      sharingUx: sharingUx.tr,
      segmentUx: segmentUx.tr,
      contentsUx: contentsUx.tr,
      homeUx: homeUx.tr,
      imageLab: imageLab.tr,
      hexUx: hexUx.tr,
      compareUx: compareUx.tr,
      rebuildUx: rebuildUx.tr,
      builderUx: builderUx.tr,
      compatUx: compatUx.tr,
      exportUx: exportUx.tr,
      boardUx: boardUx.tr,
      flashUx: flashUx.tr,
      backupUx: backupUx.tr,
      filesUx: filesUx.tr,
      monitorUx: monitorUx.tr,
      healthUx: healthUx.tr,
      reportUx: reportUx.tr,
      imageUx: imageUx.tr,
      firmwareUx: firmwareUx.tr,
      editorUx: editorUx.tr,
      labUx: labUx.tr,
      recoveryUx: recoveryUx.tr,
      serialUx: serialUx.tr,
      binaryUx: binaryUx.tr,
      previewUx: previewUx.tr,
      volumeTools: volumeTools.tr,
      ...tr,
      $vuetify: vuetifyTr,
    },
    de: {
      overviewUx: overviewUx.de,
      installedUx: installedUx.de,
      impactUx: impactUx.de,
      replacementUx: replacementUx.de,
      transferUx: transferUx.de,
      recoveryScanUx: recoveryScanUx.de,
      diffUx: diffUx.de,
      sharingUx: sharingUx.de,
      segmentUx: segmentUx.de,
      contentsUx: contentsUx.de,
      homeUx: homeUx.de,
      imageLab: imageLab.de,
      hexUx: hexUx.de,
      compareUx: compareUx.de,
      rebuildUx: rebuildUx.de,
      builderUx: builderUx.de,
      compatUx: compatUx.de,
      exportUx: exportUx.de,
      boardUx: boardUx.de,
      flashUx: flashUx.de,
      backupUx: backupUx.de,
      filesUx: filesUx.de,
      monitorUx: monitorUx.de,
      healthUx: healthUx.de,
      reportUx: reportUx.de,
      imageUx: imageUx.de,
      firmwareUx: firmwareUx.de,
      editorUx: editorUx.de,
      labUx: labUx.de,
      recoveryUx: recoveryUx.de,
      serialUx: serialUx.de,
      binaryUx: binaryUx.de,
      previewUx: previewUx.de,
      volumeTools: volumeTools.de,
      ...de,
      $vuetify: vuetifyDe,
    },
    cs: {
      overviewUx: overviewUx.cs,
      installedUx: installedUx.cs,
      impactUx: impactUx.cs,
      replacementUx: replacementUx.cs,
      transferUx: transferUx.cs,
      recoveryScanUx: recoveryScanUx.cs,
      diffUx: diffUx.cs,
      sharingUx: sharingUx.cs,
      segmentUx: segmentUx.cs,
      contentsUx: contentsUx.cs,
      homeUx: homeUx.cs,
      imageLab: imageLab.cs,
      hexUx: hexUx.cs,
      compareUx: compareUx.cs,
      rebuildUx: rebuildUx.cs,
      builderUx: builderUx.cs,
      compatUx: compatUx.cs,
      exportUx: exportUx.cs,
      boardUx: boardUx.cs,
      flashUx: flashUx.cs,
      backupUx: backupUx.cs,
      filesUx: filesUx.cs,
      monitorUx: monitorUx.cs,
      healthUx: healthUx.cs,
      reportUx: reportUx.cs,
      imageUx: imageUx.cs,
      firmwareUx: firmwareUx.cs,
      editorUx: editorUx.cs,
      labUx: labUx.cs,
      recoveryUx: recoveryUx.cs,
      serialUx: serialUx.cs,
      binaryUx: binaryUx.cs,
      previewUx: previewUx.cs,
      volumeTools: volumeTools.cs,
      ...cs,
      $vuetify: vuetifyCs,
    },
    es: {
      overviewUx: overviewUx.es,
      installedUx: installedUx.es,
      impactUx: impactUx.es,
      replacementUx: replacementUx.es,
      transferUx: transferUx.es,
      recoveryScanUx: recoveryScanUx.es,
      diffUx: diffUx.es,
      sharingUx: sharingUx.es,
      segmentUx: segmentUx.es,
      contentsUx: contentsUx.es,
      homeUx: homeUx.es,
      imageLab: imageLab.es,
      hexUx: hexUx.es,
      compareUx: compareUx.es,
      rebuildUx: rebuildUx.es,
      builderUx: builderUx.es,
      compatUx: compatUx.es,
      exportUx: exportUx.es,
      boardUx: boardUx.es,
      flashUx: flashUx.es,
      backupUx: backupUx.es,
      filesUx: filesUx.es,
      monitorUx: monitorUx.es,
      healthUx: healthUx.es,
      reportUx: reportUx.es,
      imageUx: imageUx.es,
      firmwareUx: firmwareUx.es,
      editorUx: editorUx.es,
      labUx: labUx.es,
      recoveryUx: recoveryUx.es,
      serialUx: serialUx.es,
      binaryUx: binaryUx.es,
      previewUx: previewUx.es,
      volumeTools: volumeTools.es,
      ...es,
      $vuetify: vuetifyEs,
    },
    vi: {
      overviewUx: overviewUx.vi,
      installedUx: installedUx.vi,
      impactUx: impactUx.vi,
      replacementUx: replacementUx.vi,
      transferUx: transferUx.vi,
      recoveryScanUx: recoveryScanUx.vi,
      diffUx: diffUx.vi,
      sharingUx: sharingUx.vi,
      segmentUx: segmentUx.vi,
      contentsUx: contentsUx.vi,
      homeUx: homeUx.vi,
      imageLab: imageLab.vi,
      hexUx: hexUx.vi,
      compareUx: compareUx.vi,
      rebuildUx: rebuildUx.vi,
      builderUx: builderUx.vi,
      compatUx: compatUx.vi,
      exportUx: exportUx.vi,
      boardUx: boardUx.vi,
      flashUx: flashUx.vi,
      backupUx: backupUx.vi,
      filesUx: filesUx.vi,
      monitorUx: monitorUx.vi,
      healthUx: healthUx.vi,
      reportUx: reportUx.vi,
      imageUx: imageUx.vi,
      firmwareUx: firmwareUx.vi,
      editorUx: editorUx.vi,
      labUx: labUx.vi,
      recoveryUx: recoveryUx.vi,
      serialUx: serialUx.vi,
      binaryUx: binaryUx.vi,
      previewUx: previewUx.vi,
      volumeTools: volumeTools.vi,
      ...vi,
      $vuetify: vuetifyVi,
    },
  },
});

export function getLanguage(): SupportedLocale {
  return normalizeLocale(i18n.global.locale.value);
}

export function setLanguage(next: string): SupportedLocale {
  const normalized = normalizeLocale(next);
  i18n.global.locale.value = normalized;

  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, normalized);
  }

  return normalized;
}
