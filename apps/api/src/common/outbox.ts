// The outbox (adr/0238): jobs and events written with the data they belong to, kept until delivered.
import { outboxEvents } from '@pageloom/db';
import { lt } from 'drizzle-orm';
import { cron } from 'temenos';
import { db } from '../database/db';

/** Delivered rows are kept this long, to look into a problem; temenos never deletes them. */
export const KEEP_DELIVERED_MS = 7 * 86_400_000;

/** Deletes rows delivered long ago. Ones still waiting, or given up, have no delivery time and stay. */
export async function cleanOutbox(now = new Date()): Promise<void> {
  await db
    .delete(outboxEvents)
    .where(lt(outboxEvents.deliveredAt, new Date(now.getTime() - KEEP_DELIVERED_MS)));
}

export const outboxCleanupCron = cron(
  'outbox-cleanup',
  '45 3 * * *',
  async function cleanDelivered() {
    await cleanOutbox();
  },
);
