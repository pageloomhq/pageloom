// The crons that visit every workspace (schedules, stuck jobs, billing, archive, audit seals).
import { organization } from '@pageloom/db';
import { gt } from 'drizzle-orm';
import { logger, withTenant } from 'temenos';
import { db } from '../database/db';

/** Workspaces are read this many at a time, so a sweep never holds the whole list. */
const PAGE = 500;

/**
 * Runs `fn` as each workspace in turn and adds up what it returns. One workspace's failure is logged
 * (with the sweep's name and the workspace, never data) and the sweep goes on to the next, so a
 * single bad row cannot stop schedules, renewals or seals for everyone after it.
 */
export async function eachWorkspace(
  sweep: string,
  fn: (workspaceId: string) => Promise<number>,
): Promise<number> {
  let total = 0;
  let after = '';
  for (;;) {
    const page = await db
      .select({ id: organization.id })
      .from(organization)
      .where(gt(organization.id, after))
      .orderBy(organization.id)
      .limit(PAGE);
    for (const { id } of page) {
      try {
        total += await withTenant(id, () => fn(id));
      } catch (error) {
        logger.error(`${sweep}: a workspace failed`, {
          workspaceId: id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const last = page.at(-1);
    if (!last || page.length < PAGE) return total;
    after = last.id;
  }
}
