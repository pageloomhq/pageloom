// What each plan may do (adr/0138; docs/design/backend.md, "Business model"). In the cloud a
// workspace's plan is in `workspace_settings.plan`; self-hosted, every workspace has the licence's
// plan (adr/0190).
import { workspaceSettings } from '@pageloom/db';
import { hasLiveKeys, type Limit, PLAN_LIMITS, type Plan } from '@pageloom/pricing';
import { transaction, withTenant } from 'temenos';
import { db } from '../database/db';
import { licencePlan } from './licence';

export { type Limit, PLANS, type Plan } from '@pageloom/pricing';

/**
 * `liveKeys`: billed `sk_live_` keys; without it only free, watermarked test keys. `sso`: workspace
 * identity providers (adr/0195), Business and Enterprise.
 */
export type Feature = 'liveKeys' | 'sso';

const SSO_PLANS: readonly Plan[] = ['business', 'enterprise'];

interface PlanRules {
  /** Features the plan includes. */
  features: ReadonlySet<Feature>;
  /** Numeric limits; `null` is no limit. */
  limits: Readonly<Record<Limit, number | null>>;
}

const rules = (plan: Plan): PlanRules => ({
  features: new Set<Feature>([
    ...(hasLiveKeys(plan) ? (['liveKeys'] as const) : []),
    ...(SSO_PLANS.includes(plan) ? (['sso'] as const) : []),
  ]),
  limits: PLAN_LIMITS[plan],
});

const RULES: Readonly<Record<Plan, PlanRules>> = {
  free: rules('free'),
  starter: rules('starter'),
  pro: rules('pro'),
  business: rules('business'),
  enterprise: rules('enterprise'),
};

export async function planOf(workspaceId: string): Promise<Plan> {
  const licensed = await licencePlan();
  if (licensed) return licensed;
  return withTenant(workspaceId, () =>
    transaction(async () => {
      const [row] = await db.select({ plan: workspaceSettings.plan }).from(workspaceSettings);
      return (row?.plan as Plan | undefined) ?? 'free';
    }),
  );
}

/** Whether the workspace's plan includes `feature`. */
export async function can(workspaceId: string, feature: Feature): Promise<boolean> {
  return RULES[await planOf(workspaceId)].features.has(feature);
}

/** The workspace's limit `name`, or `null` for none. */
export async function limit(workspaceId: string, name: Limit): Promise<number | null> {
  return RULES[await planOf(workspaceId)].limits[name];
}
