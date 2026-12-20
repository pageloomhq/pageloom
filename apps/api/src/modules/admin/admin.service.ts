// The platform admin panel's API (build item 4.13a, adr/0164): what support needs to answer plan,
// credit, member and job questions without a database shell. Workspace tables are read inside
// `withTenant`, so row-level security holds. Every look at a workspace and every change is written to
// that workspace's audit log with actor type `admin`.
import {
  abuseReport,
  auditEvent,
  member,
  organization,
  template,
  usageEvent,
  user,
  workspaceSettings,
  workspaceSuspension,
} from '@pageloom/db';
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import { currentUser, NotFoundException, type Static, transaction, withTenant } from 'temenos';
import { audit } from '../../common/audit';
import { type Plan, planOf } from '../../common/entitlements';
import { licenceState } from '../../common/licence';
import { suspensionOf } from '../../common/suspension';
import { db } from '../../database/db';
import type { AuditQuery } from '../audit/audit.schema';
import { auditService } from '../audit/audit.service';
import { creditsService } from '../credits/credits.service';
import { jobsService } from '../jobs/jobs.service';
import { webhooksService } from '../webhooks/webhooks.service';
import type {
  AbuseReport,
  AdminJob,
  AdminWorkspace,
  ReportDecision,
  UserHit,
  WorkspaceHit,
} from './admin.schema';

/** At most this many hits per search. */
const MOST_HITS = 25;
/** A look at the same workspace by the same admin is recorded at most this often. */
const LOOK_EVERY_MS = 10 * 60_000;

/** `q` as a LIKE pattern that matches it anywhere, its own wildcards taken literally. */
export const contains = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

async function workspaceRow(workspaceId: string) {
  const [row] = await db.select().from(organization).where(eq(organization.id, workspaceId));
  if (!row) throw new NotFoundException('Workspace not found');
  return row;
}

/**
 * Records that a platform admin looked at a workspace (`action`), unless the same admin recorded the
 * same look in the last 10 minutes.
 */
async function looked(workspaceId: string, action: string, target: { type: string; id: string }) {
  const adminId = currentUser()?.id ?? null;
  await withTenant(workspaceId, () =>
    transaction(async () => {
      const [recent] = await db
        .select({ seq: auditEvent.seq })
        .from(auditEvent)
        .where(
          and(
            eq(auditEvent.action, action),
            eq(auditEvent.actorType, 'admin'),
            adminId ? eq(auditEvent.actorId, adminId) : sql`true`,
            eq(auditEvent.targetId, target.id),
            gt(auditEvent.createdAt, new Date(Date.now() - LOOK_EVERY_MS)),
          ),
        )
        .limit(1);
      if (!recent) await audit({ action, target, actor: { id: adminId, type: 'admin' } });
    }),
  );
}

const withoutUrl = <T extends { url?: string }>({ url: _url, ...job }: T) => job;

export const adminService = {
  /** The deployment's licence state (adr/0190). */
  async licence() {
    const state = await licenceState();
    const l = state.licence;
    return {
      ...state,
      licence: l
        ? {
            id: l.id,
            customer: l.customer,
            plan: l.plan,
            issuedAt: l.issuedAt,
            expiresAt: l.expiresAt,
          }
        : null,
    };
  },

  /**
   * Counts of one UTC month across every workspace: what a self-hosted customer sends us (adr/0190).
   * Usage events are per workspace (row-level security), so each workspace is read as itself.
   */
  async usageReport(month: string) {
    const from = new Date(`${month}-01T00:00:00Z`);
    const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
    const workspaces = await db.select({ id: organization.id }).from(organization);
    let active = 0;
    let documents = 0;
    let pages = 0;
    let testDocuments = 0;
    for (const { id } of workspaces) {
      const [row] = await withTenant(id, () =>
        transaction(() =>
          db
            .select({
              live: sql<number>`count(*) filter (where not ${usageEvent.test})::int`,
              test: sql<number>`count(*) filter (where ${usageEvent.test})::int`,
              pages: sql<number>`coalesce(sum(${usageEvent.pages}) filter (where not ${usageEvent.test}), 0)::int`,
            })
            .from(usageEvent)
            .where(and(gte(usageEvent.createdAt, from), lt(usageEvent.createdAt, to))),
        ),
      );
      if (!row || row.live + row.test === 0) continue;
      active += 1;
      documents += row.live;
      testDocuments += row.test;
      pages += row.pages;
    }
    const report = {
      month,
      licenceId: (await licenceState()).licence?.id ?? null,
      workspaces: active,
      documents,
      pages,
      testDocuments,
      generatedAt: new Date().toISOString(),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(report));
    const digest = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
    return { ...report, digest };
  },

  /** Workspaces whose name, slug or ID matches, or that a matching user belongs to. */
  async workspaces(q: string): Promise<Static<typeof WorkspaceHit>[]> {
    const like = contains(q.trim());
    const owners = db
      .select({ id: member.organizationId })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(or(ilike(user.email, like), ilike(user.name, like)));
    const rows = await db
      .select({
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        createdAt: organization.createdAt,
        members: sql<number>`(select count(*)::int from ${member} where ${member.organizationId} = ${organization.id})`,
      })
      .from(organization)
      .where(
        or(
          eq(organization.id, q.trim()),
          ilike(organization.name, like),
          ilike(organization.slug, like),
          inArray(organization.id, owners),
        ),
      )
      .orderBy(desc(organization.createdAt))
      .limit(MOST_HITS);
    return rows;
  },

  /** Users whose email, name or ID matches, with their workspaces. */
  async users(q: string): Promise<Static<typeof UserHit>[]> {
    const like = contains(q.trim());
    const rows = await db
      .select()
      .from(user)
      .where(or(eq(user.id, q.trim()), ilike(user.email, like), ilike(user.name, like)))
      .orderBy(asc(user.email))
      .limit(MOST_HITS);
    if (rows.length === 0) return [];
    const memberships = await db
      .select({
        userId: member.userId,
        id: organization.id,
        name: organization.name,
        role: member.role,
      })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(
        inArray(
          member.userId,
          rows.map((row) => row.id),
        ),
      );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      banned: row.banned ?? false,
      banReason: row.banReason ?? null,
      twoFactorEnabled: row.twoFactorEnabled ?? false,
      createdAt: row.createdAt,
      workspaces: memberships
        .filter((m) => m.userId === row.id)
        .map(({ id, name, role }) => ({ id, name, role })),
    }));
  },

  /** A workspace as support sees it; the look is recorded in its audit log. */
  async workspace(workspaceId: string): Promise<Static<typeof AdminWorkspace>> {
    const row = await workspaceRow(workspaceId);
    const members = await db
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        role: member.role,
        twoFactorEnabled: user.twoFactorEnabled,
        banned: user.banned,
        joinedAt: member.createdAt,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, workspaceId))
      .orderBy(asc(member.createdAt));
    const inside = await withTenant(workspaceId, async () => {
      const [settings] = await transaction(() => db.select().from(workspaceSettings));
      const [templates] = await transaction(() => db.select({ n: count() }).from(template));
      const [credits, usage, jobs, webhooks] = await Promise.all([
        creditsService.overview(),
        creditsService.usage(),
        jobsService.list(),
        webhooksService.list(),
      ]);
      return {
        plan: ((settings?.plan as Plan | undefined) ?? 'free') as Plan,
        requireTwoFactor: settings?.requireTwoFactor ?? false,
        templates: templates?.n ?? 0,
        credits,
        usage: usage.slice(0, 20),
        jobs: jobs.slice(0, 20).map(withoutUrl),
        webhooks,
      };
    });
    await looked(workspaceId, 'admin.workspace_viewed', { type: 'workspace', id: workspaceId });
    const suspended = await suspensionOf(workspaceId);
    return {
      suspension: suspended
        ? { reason: suspended.reason, suspendedAt: suspended.suspendedAt }
        : null,
      id: row.id,
      name: row.name,
      slug: row.slug,
      createdAt: row.createdAt,
      ...inside,
      members: members.map((m) => ({
        ...m,
        twoFactorEnabled: m.twoFactorEnabled ?? false,
        banned: m.banned ?? false,
      })),
    };
  },

  /** One job with its error; never its file link. */
  async job(workspaceId: string, jobId: string): Promise<Static<typeof AdminJob>> {
    await workspaceRow(workspaceId);
    const job = await withTenant(workspaceId, () => jobsService.get(jobId));
    await looked(workspaceId, 'admin.job_viewed', { type: 'job', id: jobId });
    return withoutUrl(job);
  },

  /** The workspace's audit log, as its owners see it. */
  async audit(workspaceId: string, query: Static<typeof AuditQuery>) {
    await workspaceRow(workspaceId);
    const page = await withTenant(workspaceId, () => auditService.list(query));
    await looked(workspaceId, 'admin.audit_viewed', { type: 'workspace', id: workspaceId });
    return page;
  },

  /** Moves the workspace to another plan (until payments exist); audited. */
  async setPlan(workspaceId: string, plan: Plan): Promise<{ plan: Plan }> {
    await workspaceRow(workspaceId);
    const adminId = currentUser()?.id ?? null;
    await withTenant(workspaceId, () =>
      transaction(async () => {
        const before = await planOf(workspaceId);
        if (before === plan) return;
        await db
          .insert(workspaceSettings)
          .values({ tenantId: workspaceId, plan })
          .onConflictDoUpdate({
            target: workspaceSettings.tenantId,
            set: { plan, updatedAt: new Date() },
          });
        await audit({
          action: 'workspace.plan_changed',
          target: { type: 'workspace', id: workspaceId },
          changes: { plan: { before, after: plan } },
          actor: { id: adminId, type: 'admin' },
        });
      }),
    );
    return { plan };
  },

  /** Reports from the public about form links (adr/0189), newest first. */
  async reports(status?: 'open' | 'dismissed' | 'actioned'): Promise<Static<typeof AbuseReport>[]> {
    const rows = await db
      .select({ report: abuseReport, workspaceName: organization.name })
      .from(abuseReport)
      .innerJoin(organization, eq(organization.id, abuseReport.workspaceId))
      .where(status ? eq(abuseReport.status, status) : sql`true`)
      .orderBy(desc(abuseReport.createdAt))
      .limit(200);
    return rows.map(({ report: { decidedBy: _d, ...report }, workspaceName }) => ({
      ...report,
      status: report.status as Static<typeof AbuseReport>['status'],
      workspaceName,
    }));
  },

  /** Closes a report; recorded in the workspace's audit log. */
  async decideReport(
    reportId: string,
    body: Static<typeof ReportDecision>,
  ): Promise<Static<typeof AbuseReport>> {
    const adminId = currentUser()?.id ?? null;
    const [updated] = await db
      .update(abuseReport)
      .set({
        status: body.status,
        note: body.note ?? '',
        decidedBy: adminId,
        decidedAt: new Date(),
      })
      .where(eq(abuseReport.id, reportId))
      .returning();
    if (!updated) throw new NotFoundException('Report not found');
    await withTenant(updated.workspaceId, () =>
      audit({
        action: 'abuse_report.decided',
        target: { type: 'abuse_report', id: reportId },
        changes: { status: { after: body.status }, linkId: { after: updated.linkId } },
        actor: { id: adminId, type: 'admin' },
      }),
    );
    const row = await workspaceRow(updated.workspaceId);
    const { decidedBy: _d, ...report } = updated;
    return {
      ...report,
      status: report.status as Static<typeof AbuseReport>['status'],
      workspaceName: row.name,
    };
  },

  /** Stops the workspace from making PDFs; it can still sign in, read and export. Audited. */
  async suspend(workspaceId: string, reason: string): Promise<{ suspended: boolean }> {
    await workspaceRow(workspaceId);
    const adminId = currentUser()?.id ?? null;
    await db
      .insert(workspaceSuspension)
      .values({ workspaceId, reason, suspendedBy: adminId })
      .onConflictDoUpdate({
        target: workspaceSuspension.workspaceId,
        set: { reason, suspendedBy: adminId, suspendedAt: new Date() },
      });
    await withTenant(workspaceId, () =>
      audit({
        action: 'workspace.suspended',
        target: { type: 'workspace', id: workspaceId },
        changes: { reason: { after: reason } },
        actor: { id: adminId, type: 'admin' },
      }),
    );
    return { suspended: true };
  },

  async unsuspend(workspaceId: string): Promise<{ suspended: boolean }> {
    await workspaceRow(workspaceId);
    const adminId = currentUser()?.id ?? null;
    const gone = await db
      .delete(workspaceSuspension)
      .where(eq(workspaceSuspension.workspaceId, workspaceId))
      .returning({ id: workspaceSuspension.workspaceId });
    if (gone.length > 0) {
      await withTenant(workspaceId, () =>
        audit({
          action: 'workspace.unsuspended',
          target: { type: 'workspace', id: workspaceId },
          actor: { id: adminId, type: 'admin' },
        }),
      );
    }
    return { suspended: false };
  },
};
