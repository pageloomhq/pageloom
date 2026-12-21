// Publishing approvals (build item 5.10a, adr/0185). Owners and admins set how many approvals a
// template needs and, optionally, who may give them. Someone who may write content asks for review of
// the draft as it is; approvers (not the person who asked) approve or reject it; once enough approve,
// it may be published (the gate is in ./gate.ts). Saving the draft again makes the request stale.
import { approvalRule, publishRequest, publishReview, template, user } from '@pageloom/db';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { currentTenant, ForbiddenException, type Static, transaction } from 'temenos';
import { allows } from '../../auth/access';
import { audit } from '../../common/audit';
import { memberRole } from '../../common/guards/workspace-access';
import { db } from '../../database/db';
import { templatesService } from '../templates/templates.service';
import {
  ApprovalError,
  type ApprovalRule,
  type NewApprovalRule,
  type NewReview,
  type PublishRequest,
} from './approvals.schema';

type RequestRow = typeof publishRequest.$inferSelect;

async function ruleOf(templateId: string): Promise<Static<typeof ApprovalRule>> {
  const [rule] = await db
    .select()
    .from(approvalRule)
    .where(eq(approvalRule.templateId, templateId));
  return { required: rule?.required ?? 0, approvers: rule?.approvers ?? [] };
}

async function revisionOf(templateId: string): Promise<number> {
  const [found] = await db
    .select({ revision: template.draftRevision })
    .from(template)
    .where(eq(template.id, templateId));
  if (!found) throw ApprovalError.REQUEST_NOT_FOUND();
  return found.revision;
}

async function names(ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inArray(user.id, wanted));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** Requests with their reviews, as answered. */
async function shapeAll(rows: RequestRow[]): Promise<Static<typeof PublishRequest>[]> {
  if (rows.length === 0) return [];
  const templateId = (rows[0] as RequestRow).templateId;
  const [revision, rule, reviews] = await Promise.all([
    revisionOf(templateId),
    ruleOf(templateId),
    db
      .select()
      .from(publishReview)
      .where(
        inArray(
          publishReview.requestId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(asc(publishReview.createdAt)),
  ]);
  const who = await names([...rows.map((r) => r.requestedBy), ...reviews.map((r) => r.reviewerId)]);
  return rows.map((row) => ({
    id: row.id,
    templateId: row.templateId,
    revision: row.revision,
    note: row.note,
    status: row.status as Static<typeof PublishRequest>['status'],
    requestedBy: row.requestedBy,
    requesterName: row.requestedBy ? (who.get(row.requestedBy) ?? null) : null,
    version: row.version,
    createdAt: row.createdAt,
    closedAt: row.closedAt,
    stale: (row.status === 'open' || row.status === 'approved') && row.revision !== revision,
    required: rule.required,
    reviews: reviews
      .filter((review) => review.requestId === row.id)
      .map((review) => ({
        reviewerId: review.reviewerId,
        reviewerName: review.reviewerId ? (who.get(review.reviewerId) ?? null) : null,
        decision: review.decision as 'approve' | 'reject',
        comment: review.comment,
        createdAt: review.createdAt,
      })),
  }));
}

async function shapeOne(row: RequestRow): Promise<Static<typeof PublishRequest>> {
  return (await shapeAll([row]))[0] as Static<typeof PublishRequest>;
}

async function findRequest(requestId: string): Promise<RequestRow> {
  const [row] = await db.select().from(publishRequest).where(eq(publishRequest.id, requestId));
  if (!row) throw ApprovalError.REQUEST_NOT_FOUND();
  return row;
}

async function roleAllows(userId: string, permission: Parameters<typeof allows>[1]) {
  const role = await memberRole(currentTenant() as string, userId);
  return role !== null && allows(role, permission);
}

export const approvalsService = {
  async rule(templateId: string): Promise<Static<typeof ApprovalRule>> {
    await templatesService.get(templateId);
    return transaction(() => ruleOf(templateId));
  },

  async setRule(
    userId: string,
    templateId: string,
    body: Static<typeof NewApprovalRule>,
  ): Promise<Static<typeof ApprovalRule>> {
    await templatesService.get(templateId);
    const approvers = [...new Set(body.approvers)].sort();
    const workspaceId = currentTenant() as string;
    for (const approver of approvers) {
      const role = await memberRole(workspaceId, approver);
      if (role === null) {
        throw ApprovalError.APPROVER_NOT_MEMBER(undefined, { details: { userId: approver } });
      }
      // Approving a publish is a content decision: viewers may comment and suggest, not approve.
      if (!allows(role, { content: ['write'] })) {
        throw ApprovalError.APPROVER_CANNOT_EDIT(undefined, { details: { userId: approver } });
      }
    }
    return transaction(async () => {
      const before = await ruleOf(templateId);
      await db
        .insert(approvalRule)
        .values({ templateId, required: body.required, approvers, updatedBy: userId })
        .onConflictDoUpdate({
          target: approvalRule.templateId,
          set: { required: body.required, approvers, updatedBy: userId, updatedAt: new Date() },
        });
      await audit({
        action: 'template.approvals_changed',
        target: { type: 'template', id: templateId },
        changes: {
          required: { before: before.required, after: body.required },
          approvers: { before: before.approvers, after: approvers },
        },
      });
      return { required: body.required, approvers };
    });
  },

  async list(templateId: string): Promise<Static<typeof PublishRequest>[]> {
    await templatesService.get(templateId);
    return transaction(async () =>
      shapeAll(
        await db
          .select()
          .from(publishRequest)
          .where(eq(publishRequest.templateId, templateId))
          .orderBy(desc(publishRequest.createdAt))
          .limit(100),
      ),
    );
  },

  async request(
    userId: string,
    templateId: string,
    note: string,
  ): Promise<Static<typeof PublishRequest>> {
    await templatesService.get(templateId);
    return transaction(async () => {
      if ((await ruleOf(templateId)).required === 0) throw ApprovalError.APPROVALS_OFF();
      const revision = await revisionOf(templateId);
      const [existing] = await db
        .select({ id: publishRequest.id })
        .from(publishRequest)
        .where(
          and(
            eq(publishRequest.templateId, templateId),
            eq(publishRequest.revision, revision),
            inArray(publishRequest.status, ['open', 'approved']),
          ),
        );
      if (existing) throw ApprovalError.REQUEST_EXISTS(undefined, { details: { id: existing.id } });
      const [row] = await db
        .insert(publishRequest)
        .values({ id: Bun.randomUUIDv7(), templateId, revision, note, requestedBy: userId })
        .returning();
      const made = row as RequestRow;
      await audit({
        action: 'publish_request.created',
        target: { type: 'publish_request', id: made.id },
        changes: { templateId: { after: templateId }, revision: { after: revision } },
      });
      return shapeOne(made);
    });
  },

  async review(
    userId: string,
    requestId: string,
    body: Static<typeof NewReview>,
  ): Promise<Static<typeof PublishRequest>> {
    const writer = await roleAllows(userId, { content: ['write'] });
    return transaction(async () => {
      const row = await findRequest(requestId);
      if (row.status !== 'open') throw ApprovalError.REQUEST_CLOSED();
      if (row.revision !== (await revisionOf(row.templateId))) {
        throw ApprovalError.REQUEST_STALE();
      }
      if (row.requestedBy === userId) {
        throw new ForbiddenException('The person who asked for review cannot approve it.');
      }
      const rule = await ruleOf(row.templateId);
      // A named approver must still edit templates now (a role may have changed since the rule).
      const allowed = writer && (rule.approvers.length === 0 || rule.approvers.includes(userId));
      if (!allowed) throw new ForbiddenException('You are not an approver of this template.');
      const [inserted] = await db
        .insert(publishReview)
        .values({
          id: Bun.randomUUIDv7(),
          requestId,
          reviewerId: userId,
          decision: body.decision,
          comment: body.comment ?? '',
        })
        .onConflictDoNothing()
        .returning({ id: publishReview.id });
      if (!inserted) throw ApprovalError.ALREADY_REVIEWED();
      const approvals = await db.$count(
        publishReview,
        and(eq(publishReview.requestId, requestId), eq(publishReview.decision, 'approve')),
      );
      const status =
        body.decision === 'reject' ? 'rejected' : approvals >= rule.required ? 'approved' : 'open';
      let current = row;
      if (status !== 'open') {
        const [updated] = await db
          .update(publishRequest)
          .set({ status, ...(status === 'rejected' && { closedAt: new Date() }) })
          .where(eq(publishRequest.id, requestId))
          .returning();
        current = updated as RequestRow;
      }
      await audit({
        action: 'publish_request.reviewed',
        target: { type: 'publish_request', id: requestId },
        changes: {
          decision: { after: body.decision },
          status: { before: row.status, after: status },
        },
      });
      return shapeOne(current);
    });
  },

  withdraw(userId: string, requestId: string): Promise<Static<typeof PublishRequest>> {
    return transaction(async () => {
      const row = await findRequest(requestId);
      if (row.requestedBy !== userId) {
        throw new ForbiddenException('Only the person who asked withdraws a request.');
      }
      if (row.status !== 'open' && row.status !== 'approved') {
        throw ApprovalError.REQUEST_CLOSED();
      }
      const [updated] = await db
        .update(publishRequest)
        .set({ status: 'withdrawn', closedAt: new Date() })
        .where(eq(publishRequest.id, requestId))
        .returning();
      await audit({
        action: 'publish_request.withdrawn',
        target: { type: 'publish_request', id: requestId },
      });
      return shapeOne(updated as RequestRow);
    });
  },
};
