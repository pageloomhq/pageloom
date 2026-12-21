// Product analytics read from what workspaces already hold (adr/0214): no events are collected,
// nothing about people is read, and only counts leave this module. Each workspace is read inside
// `withTenant`, so row-level security holds, like the admin usage report.
import {
  apiKey,
  deliveryTarget,
  generationJob,
  organization,
  publicLink,
  schedule,
  template,
  templateComment,
  templateDeployment,
  templateVersion,
  usageEvent,
  webhookEndpoint,
} from '@pageloom/db';
import { eq, gte, min, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { transaction, withTenant } from 'temenos';
import {
  cohorts,
  medianHoursToFirstPdf,
  type WorkspaceMilestones,
} from '../../common/analytics-funnel';
import { planOf } from '../../common/entitlements';
import { db } from '../../database/db';

const FEATURES = {
  jobs: generationJob,
  schedules: schedule,
  formLinks: publicLink,
  webhooks: webhookEndpoint,
  deliveryTargets: deliveryTarget,
  comments: templateComment,
} as const;
export type Feature = keyof typeof FEATURES;

const first = async (table: PgTable & { createdAt: unknown }, where?: unknown) => {
  const t = table as unknown as { createdAt: Parameters<typeof min>[0] };
  const query = db.select({ at: min(t.createdAt) }).from(table as PgTable);
  const [row] = await (where ? query.where(where as never) : query);
  return (row?.at as Date | null) ?? undefined;
};

export const analyticsService = {
  async report(weeks: number, now = new Date()) {
    const since = new Date(now.getTime() - (weeks * 7 + 7) * 86_400_000);
    const recent = new Date(now.getTime() - 30 * 86_400_000);
    const workspaces = await db
      .select({ id: organization.id, createdAt: organization.createdAt })
      .from(organization);
    const rows: WorkspaceMilestones[] = [];
    const adoption = Object.fromEntries(Object.keys(FEATURES).map((f) => [f, 0])) as Record<
      Feature,
      number
    >;
    let active = 0;
    for (const ws of workspaces) {
      const read = await withTenant(ws.id, () =>
        transaction(async () => {
          const reached: WorkspaceMilestones['reached'] = {};
          if (ws.createdAt >= since) {
            const set = (step: keyof typeof reached, at: Date | undefined) => {
              if (at) reached[step] = at;
            };
            set('template', await first(template));
            set('published', await first(templateVersion));
            set(
              'deployed',
              await first(templateDeployment, eq(templateDeployment.environment, 'production')),
            );
            set('key', await first(apiKey));
            set('testPdf', await first(usageEvent, eq(usageEvent.test, true)));
            set('livePdf', await first(usageEvent, eq(usageEvent.test, false)));
          }
          const used: Feature[] = [];
          for (const [name, table] of Object.entries(FEATURES) as [Feature, PgTable][]) {
            const t = table as unknown as { createdAt: Parameters<typeof gte>[0] };
            const [hit] = await db
              .select({ one: sql<number>`1` })
              .from(table)
              .where(gte(t.createdAt, recent))
              .limit(1);
            if (hit) used.push(name);
          }
          const [made] = await db
            .select({ one: sql<number>`1` })
            .from(usageEvent)
            .where(gte(usageEvent.createdAt, recent))
            .limit(1);
          return { reached, used, active: Boolean(made) };
        }),
      );
      if (read.active) active += 1;
      for (const f of read.used) adoption[f] += 1;
      if (ws.createdAt >= since) {
        // A plan has no start date here: only whether the workspace pays now is counted.
        if ((await planOf(ws.id)) !== 'free') read.reached.paid = ws.createdAt;
        rows.push({ createdAt: ws.createdAt, reached: read.reached });
      }
    }
    return {
      generatedAt: now.toISOString(),
      cohorts: cohorts(rows, weeks, now),
      medianHoursToFirstPdf: medianHoursToFirstPdf(rows),
      last30Days: { workspaces: workspaces.length, active, adoption },
    };
  },
};
