// What each plan may do (adr/0138; docs/design/backend.md, "Business model"). In the cloud a
// workspace's plan is in `workspace_settings.plan`; self-hosted, every workspace has the licence's
// plan (adr/0190).
import { workspaceSettings } from '@pageloom/db';
import { transaction, withTenant } from 'temenos';
import { db } from '../database/db';
import { licencePlan } from './licence';

export const PLANS = ['free', 'starter', 'pro', 'business', 'enterprise'] as const;
export type Plan = (typeof PLANS)[number];

interface PlanRules {
  /** Features the plan includes. */
  features: ReadonlySet<Feature>;
  /** Numeric limits; `null` is no limit. */
  limits: Readonly<Record<Limit, number | null>>;
}

/**
 * `liveKeys`: billed `sk_live_` keys; without it only free, watermarked test keys. `sso`: workspace
 * identity providers (adr/0195).
 */
export type Feature = 'liveKeys' | 'sso';
/**
 * `jobRecords`: records one job may have. `mailPerDay`: delivery mail recipients a day (adr/0169),
 * which keeps one workspace from hurting the sender's reputation for everyone. `assistantPerDay`:
 * template assistant turns a day (adr/0171), which bounds what a workspace's model use costs.
 */
export type Limit = 'jobRecords' | 'mailPerDay' | 'assistantPerDay';

const paid = (
  jobRecords: number,
  mailPerDay: number,
  assistantPerDay: number,
  more: Feature[] = [],
): PlanRules => ({
  features: new Set<Feature>(['liveKeys', ...more]),
  limits: { jobRecords, mailPerDay, assistantPerDay },
});

const RULES: Readonly<Record<Plan, PlanRules>> = {
  free: { features: new Set(), limits: { jobRecords: 100, mailPerDay: 50, assistantPerDay: 20 } },
  starter: paid(1_000, 500, 200),
  pro: paid(10_000, 2_000, 1_000),
  business: paid(10_000, 10_000, 5_000, ['sso']),
  enterprise: paid(10_000, 10_000, 5_000, ['sso']),
};

/** The workspace's plan; `free` when it has none yet. */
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
