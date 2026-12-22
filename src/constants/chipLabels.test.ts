import { describe, expect, it } from 'vitest';
import { PACKAGE_LABELS, EMBEDDED_FLASH_CAPACITY, packageFormFactor } from './chipLabels';
import { buildEsp32SecurityFacts, buildSecurityFacts } from '../services/securityInfo';

it('uses all seven classic ESP32 counter bits without inferring newer security capabilities', () => {
  const facts = buildEsp32SecurityFacts({
    flashCryptCnt: 0x60, flashEncryptionEnabled: false, secureBootEnabled: false, hardJtagDisabled: true,
  });
  expect(Object.fromEntries(facts.map(({ label, value }) => [label, value]))).toEqual({
    'Flash Encryption': 'disabled',
    'Flash Encryption Details': 'FLASH_CRYPT_CNT=0x60 (set bits=2)',
    'Secure Boot': 'disabled',
    'JTAG Protection': 'HARD disabled',
  });
});

describe('ESP32-C6 device details', () => {
  it('distinguishes the two embedded flash variants sharing package code one', () => {
    const label = PACKAGE_LABELS['ESP32-C6'];
    expect(label(0)).toBe('ESP32-C6 (QFN40)');
    expect(label(1, 1)).toBe('ESP32-C6FH4 (QFN32)');
    expect(label(1, 2)).toBe('ESP32-C6FH8 (QFN32)');
    expect(label(1)).toBe('ESP32-C6 (QFN32)');
    expect(label(7)).toBeNull();
    expect(EMBEDDED_FLASH_CAPACITY['ESP32-C6']).toEqual({ 1: '4MB', 2: '8MB' });
    expect(packageFormFactor('ESP32-C6', 'QFN32')).toBe('32-pin QFN (5 mm x 5 mm)');
    expect(packageFormFactor('ESP32-C6', 'QFN40')).toBe('40-pin QFN (5 mm x 5 mm)');
  });

  it('uses the C6 security capabilities and USB flags', () => {
    const facts = buildSecurityFacts({
      flags: 0, flashCryptCnt: 0, keyPurposes: [], chipId: 13, apiVersion: 0,
    }, 'ESP32-C6');
    const value = (name: string) => facts.find(fact => fact.label === name)?.value;
    expect(value('Flash Encryption Mode')).toContain('XTS AES');
    expect(value('Secure Boot Type')).toContain('v2');
    expect(value('USB Protection')).toBe('enabled');
  });
});
