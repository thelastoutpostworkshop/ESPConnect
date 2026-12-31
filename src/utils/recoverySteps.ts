import type { StartupFinding } from './startupCheck';

export type ConnectionIssue = 'interrupted' | 'repeated' | 'failed';

const startupSteps = new Map([
  ['healthUx.erased', 'boot'],
  ['healthUx.invalid', 'boot'],
  ['healthUx.badTable', 'table'],
  ['healthUx.missingTable', 'table'],
  ['apps.alerts.noApplications', 'table'],
  ['healthUx.apps', 'app'],
  ['healthUx.badSelection', 'slot'],
  ['apps.inspection.unavailable', 'ota'],
]);

export function recoverySteps(issue?: ConnectionIssue | null, findings: readonly StartupFinding[] = []) {
  if (issue) {
    if (issue === 'repeated') return ['cable', 'loop', 'assist'];
    return issue === 'failed' ? ['port', 'cable', 'assist'] : ['cable', 'port', 'assist'];
  }
  const steps = new Set<string>();
  for (const finding of findings) {
    const step = startupSteps.get(finding.key);
    if (finding.status === 'warning' && step) steps.add(step);
  }
  return steps.size ? ['backup', ...steps] : [];
}
