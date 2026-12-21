// The first-run checklist on the templates page (build item 6.4, adr/0212): each step is done when
// the workspace shows it, never when a box is ticked, so it stays true after a reload or on another
// device.
import type { ApiKey } from '../lib/api';

export interface TemplateState {
  id: string;
  latestVersion: number | null;
  environments: { staging: number | null; production: number | null };
}

export type StepId = 'template' | 'publish' | 'deploy' | 'key' | 'pdf';

export interface Step {
  id: StepId;
  done: boolean;
  /** The template the step's link opens, when it needs one. */
  templateId?: string;
}

export function onboardingSteps(state: {
  templates: readonly TemplateState[];
  keys: readonly Pick<ApiKey, 'id'>[];
  /** Pages made, with test or live keys, the studio or forms. */
  generated: number;
}): Step[] {
  const first = state.templates[0];
  const published = state.templates.find((t) => t.latestVersion !== null);
  const deployed = state.templates.find((t) => t.environments.production !== null);
  const link = (t: TemplateState | undefined) => (t ? { templateId: t.id } : {});
  return [
    { id: 'template', done: state.templates.length > 0 },
    { id: 'publish', done: published !== undefined, ...link(published ?? first) },
    { id: 'deploy', done: deployed !== undefined, ...link(deployed ?? published ?? first) },
    { id: 'key', done: state.keys.length > 0 },
    { id: 'pdf', done: state.generated > 0 },
  ];
}

export const HIDE_KEY = (workspaceId: string) => `pageloom.onboarding.${workspaceId}`;
