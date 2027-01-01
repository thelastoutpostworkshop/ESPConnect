import { describe, expect, it } from 'vitest';
import { recoverySteps } from './recoverySteps';

describe('recovery guide', () => {
  it('stays hidden until there is a problem', () => {
    expect(recoverySteps(null, [{ key: 'healthUx.apps', status: 'success' }])).toEqual([]);
    expect(recoverySteps()).toEqual([]);
  });

  it('discards stale startup findings on connection loss', () => {
    expect(recoverySteps('repeated', [{ key: 'healthUx.erased', status: 'warning' }]))
      .toEqual(['cable', 'loop']);
    expect(recoverySteps('failed')).toEqual(['port', 'cable']);
    expect(recoverySteps('interrupted')).toEqual(['cable', 'port']);
  });

  it('lists backup once and keeps app and OTA checks separate', () => {
    expect(recoverySteps(null, [
      { key: 'healthUx.invalid', status: 'warning' },
      { key: 'healthUx.table', status: 'success' },
      { key: 'healthUx.apps', status: 'warning' },
      { key: 'healthUx.badSelection', status: 'warning' },
    ])).toEqual(['backup', 'boot', 'app', 'slot']);
    expect(recoverySteps(null, [{ key: 'healthUx.missingTable', status: 'warning' }]))
      .toEqual(['backup', 'table']);
  });
});
