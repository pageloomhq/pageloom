// The outbox (adr/0238): a job added inside a transaction commits, or rolls back, with its data.
import { afterAll, describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { queue, runWithContext, transaction } from 'temenos';
import { app } from '../src/app';
import { deliverWebhook } from '../src/modules/webhooks/webhooks.service';
import { hasDatabase } from './env';
import { startApp } from './helpers';

describe.skipIf(!hasDatabase)('outbox', () => {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  afterAll(() => sql.close());

  const workspaceId = Bun.randomUUIDv7();
  const add = (deliveryId: string) => queue.add(deliverWebhook, { workspaceId, deliveryId });
  const stored = (deliveryId: string) =>
    sql`select delivered_at from outbox_events where payload->'payload'->>'deliveryId' = ${deliveryId}`;

  it('stores a job with the transaction that adds it, and hands it to the queue', async () => {
    startApp();
    const id = Bun.randomUUIDv7();
    await runWithContext(app, () => transaction(() => add(id)));
    const rows = await stored(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].delivered_at).not.toBeNull();
  });

  it('drops a job whose transaction rolls back', async () => {
    startApp();
    const id = Bun.randomUUIDv7();
    const failed = runWithContext(app, () =>
      transaction(async () => {
        await add(id);
        throw new Error('rolled back');
      }),
    );
    await expect(failed).rejects.toThrow('rolled back');
    expect(await stored(id)).toHaveLength(0);
  });
});
