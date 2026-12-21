import { describe, expect, test } from 'bun:test';
import { onboardingSteps } from './onboarding-steps';

const tpl = (id: string, latestVersion: number | null, production: number | null = null) => ({
  id,
  latestVersion,
  environments: { staging: null, production },
});

describe('onboardingSteps', () => {
  test('a new workspace has every step to do', () => {
    const steps = onboardingSteps({ templates: [], keys: [], generated: 0 });
    expect(steps.map((s) => [s.id, s.done])).toEqual([
      ['template', false],
      ['publish', false],
      ['deploy', false],
      ['key', false],
      ['pdf', false],
    ]);
    expect(steps[1]?.templateId).toBeUndefined();
  });

  test('steps follow what the workspace has, and link the right template', () => {
    const steps = onboardingSteps({
      templates: [tpl('a', null), tpl('b', 2)],
      keys: [{ id: 'k' }],
      generated: 0,
    });
    expect(steps.filter((s) => s.done).map((s) => s.id)).toEqual(['template', 'publish', 'key']);
    expect(steps.find((s) => s.id === 'publish')?.templateId).toBe('b');
    expect(steps.find((s) => s.id === 'deploy')?.templateId).toBe('b');
  });

  test('everything done', () => {
    const steps = onboardingSteps({
      templates: [tpl('a', 1, 1)],
      keys: [{ id: 'k' }],
      generated: 3,
    });
    expect(steps.every((s) => s.done)).toBe(true);
  });
});
