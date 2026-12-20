// The publishing gate (adr/0185), used inside the publish transaction. Only the database: the
// templates service imports it, so it must not import that service back.
import { approvalRule, publishRequest } from '@pageloom/db';
import { and, eq } from 'drizzle-orm';
import { db } from '../database/db';

/** The rule's required count, 0 when the template has none. */
export async function requiredApprovals(templateId: string): Promise<number> {
  const [rule] = await db
    .select({ required: approvalRule.required })
    .from(approvalRule)
    .where(eq(approvalRule.templateId, templateId));
  return rule?.required ?? 0;
}

/**
 * `null` when the template needs no approval; the approved request's ID for this revision; `false`
 * when it needs one and has none.
 */
export async function approvedRequest(
  templateId: string,
  revision: number,
): Promise<string | null | false> {
  if ((await requiredApprovals(templateId)) === 0) return null;
  const [request] = await db
    .select({ id: publishRequest.id })
    .from(publishRequest)
    .where(
      and(
        eq(publishRequest.templateId, templateId),
        eq(publishRequest.revision, revision),
        eq(publishRequest.status, 'approved'),
      ),
    );
  return request?.id ?? false;
}

export async function markPublished(requestId: string, version: number): Promise<void> {
  await db
    .update(publishRequest)
    .set({ status: 'published', version, closedAt: new Date() })
    .where(eq(publishRequest.id, requestId));
}
