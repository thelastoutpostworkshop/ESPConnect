import { describe, expect, it } from 'vitest';
import { i18n, supportedLocales } from '../plugins/i18n';

const workflows = ['boardUx', 'flashUx', 'backupUx', 'filesUx', 'healthUx', 'monitorUx', 'reportUx', 'imageUx', 'firmwareUx', 'editorUx', 'previewUx', 'volumeTools', 'labUx', 'recoveryUx', 'serialUx', 'binaryUx'];

function placeholders(locale: string, section: string) {
  const messages: Record<string, unknown> = i18n.global.getLocaleMessage(locale);
  const entries = messages[section] as Record<string, string>;
  expect(entries, section).toBeDefined();
  return Object.fromEntries(Object.entries(entries).map(([key, value]) => {
    expect(value.trim(), section + '.' + key).not.toBe('');
    return [key, Array.from(value.matchAll(/\{\w+\}/g), match => match[0]).sort()];
  }));
}

describe('translated board tools', () => {
  it.each(supportedLocales)('registers the same labels and placeholders in %s', locale => {
    for (const section of workflows) {
      expect(placeholders(locale, section), section).toEqual(placeholders('en', section));
    }
  });
});
