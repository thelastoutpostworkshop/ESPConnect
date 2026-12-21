import { expect, it } from 'vitest';
import { buildSecurityFacts } from '../src/services/securityInfo';

it('reports H2 security capabilities independently of the current enable flags', () => {
  const facts = buildSecurityFacts({
    chipId: 16, apiVersion: 0, flags: 0, flashCryptCnt: 0, keyPurposes: Array(7).fill(0),
  }, 'ESP32-H2');

  const value = (label: string) => facts.find(fact => fact.label === label)?.value;
  expect(value('Flash Encryption Mode')).toContain('XTS AES');
  expect(value('Secure Boot Type')).toContain('v2');
  expect(value('Secure Boot')).toBe('disabled');
  expect(value('Security Note')).toBeUndefined();
});
