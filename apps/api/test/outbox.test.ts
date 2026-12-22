// The outbox (adr/0238): a job added inside a transaction commits, or rolls back, with its data.
import { afterAll, describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { queue, runWithContext, transaction } from 'temenos';
import { app } from '../src/app';
import { cleanOutbox, KEEP_DELIVERED_MS } from '../src/common/outbox';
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

  it('deletes rows a week after delivery, never ones still waiting', async () => {
    startApp();
    const [old, fresh, waiting] = [0, 1, 2].map(() => crypto.randomUUID()) as [
      string,
      string,
      string,
    ];
    const long = new Date(Date.now() - KEEP_DELIVERED_MS - 60_000);
    // A name nothing listens to, so the relay leaves the rows alone.
    await sql`insert into outbox_events (id, name, payload, created_at, delivered_at) values
      (${old}, 'test.none', '{}', ${long}, ${long}),
      (${fresh}, 'test.none', '{}', ${long}, now()),
      (${waiting}, 'test.none', '{}', ${long}, null)`;
    await runWithContext(app, () => cleanOutbox());
    const left = await sql`select id from outbox_events where id in (${old}, ${fresh}, ${waiting})`;
    expect(left.map((row: { id: string }) => row.id).sort()).toEqual([fresh, waiting].sort());
    await sql`delete from outbox_events where id in (${fresh}, ${waiting})`;
  });
});
