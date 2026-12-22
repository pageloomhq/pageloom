// Credits, usage and plans (build item 3.5, adr/0138): billing exactly once under retries and
// failures. On a real port against PostgreSQL as the app role.
import { describe, expect, it, spyOn } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { SQL } from 'bun';
import { queue, runWithContext } from 'temenos';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';
import { generateSource } from '../generate/generate.service';
import { creditsService, refundSoon } from './credits.service';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const invoice: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  fonts,
);
const STARTING = Number(process.env.STARTING_CREDITS);

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

async function published(s: Session): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Invoice', template: invoice } }),
  );
  expect(
    (await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' })).status,
  ).toBe(201);
  return created.id;
}

const balance = async (s: Session): Promise<number> =>
  (await json(await s.call(`${ws(s)}/credits`))).balance;

/** Runs `query` as the app role inside the workspace, as the api does. */
async function asWorkspace<T>(workspaceId: string, query: (sql: SQL) => Promise<T>): Promise<T> {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  try {
    return await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${workspaceId}, true)`;
      return query(tx as unknown as SQL);
    });
  } finally {
    await sql.close();
  }
}

/** Takes credits away, as an adjustment would. */
const take = (s: Session, amount: number) =>
  asWorkspace(
    s.workspaceId,
    (sql) =>
      sql`insert into credit_ledger (id, amount, kind, source) values (${Bun.randomUUIDv7()}, ${-amount}, 'adjust', ${`test:${Bun.randomUUIDv7()}`})`,
  );

async function finished(s: Session, id: string) {
  const end = Date.now() + 4_000;
  for (;;) {
    const job = await json(await s.call(`${ws(s)}/jobs/${id}`));
    if (job.status === 'succeeded' || job.status === 'failed' || Date.now() > end) return job;
    await Bun.sleep(100);
  }
}

describe.skipIf(!hasDatabase)('credits', () => {
  it('starts a workspace with its starting credits on the free plan', async () => {
    const ann = await signUp('Ann');
    const credits = await json(await ann.call(`${ws(ann)}/credits`));
    expect(credits).toMatchObject({ balance: STARTING, plan: 'free' });
    expect(credits.entries).toMatchObject([{ kind: 'grant', amount: STARTING, source: 'start' }]);
  });

  it('charges a generation once per Idempotency-Key, and dry runs and refused data never', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const generate = (headers: Record<string, string> = {}, data: unknown = { number: '1' }) =>
      ann.call(`${ws(ann)}/templates/${id}/generate`, { body: { version: 1, data }, headers });
    const first = await generate({ 'idempotency-key': 'order-1' });
    expect(first.status).toBe(200);
    await first.arrayBuffer();
    const again = await generate({ 'idempotency-key': 'order-1' });
    expect(again.status).toBe(200);
    await again.arrayBuffer();
    await ann.call(`${ws(ann)}/templates/${id}/validate`, {
      body: { version: 1, data: {}, layout: true },
    });
    await Bun.sleep(100); // the usage event is written when the stream ends
    expect(await balance(ann)).toBe(STARTING - 1);
    const usage = await json(await ann.call(`${ws(ann)}/usage`));
    expect(usage).toMatchObject([
      { pages: 1, credits: 1, templateId: id, version: 1, test: false },
    ]);
    // Without a key every request is its own charge.
    await (await generate()).arrayBuffer();
    await Bun.sleep(100);
    expect(await balance(ann)).toBe(STARTING - 2);
  });

  it('refuses with 402 when the credits run out', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    await take(ann, STARTING);
    const refused = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: { number: '1' } },
    });
    expect(refused.status).toBe(402);
    expect(await json(refused)).toMatchObject({
      code: 'CREDITS_EXHAUSTED',
      details: { balance: 0, needed: 1 },
    });
    const job = await ann.call(`${ws(ann)}/jobs`, {
      body: { templateId: id, version: 1, output: 'zip', records: [{ number: '1' }] },
    });
    expect(job.status).toBe(402);
    expect(await balance(ann)).toBe(0);
  });

  it('keeps trying a refund that neither the database nor the queue would take', async () => {
    const ann = await signUp('Ann');
    const source = `test:${Bun.randomUUIDv7()}`;
    await asWorkspace(
      ann.workspaceId,
      (sql) =>
        sql`insert into credit_ledger (id, amount, kind, source) values (${Bun.randomUUIDv7()}, -1, 'debit', ${source})`,
    );
    const database = spyOn(creditsService, 'refund').mockRejectedValueOnce(new Error('database'));
    const redis = spyOn(queue, 'add').mockRejectedValueOnce(new Error('redis'));
    try {
      await runWithContext(app, { tenantId: ann.workspaceId }, () => refundSoon(source, [50]));
      expect(redis).toHaveBeenCalledTimes(1);
      expect(await balance(ann)).toBe(STARTING - 1);
      const end = Date.now() + 3_000;
      while ((await balance(ann)) !== STARTING && Date.now() < end) await Bun.sleep(50);
      expect(await balance(ann)).toBe(STARTING);
      expect(database).toHaveBeenCalledTimes(2);
    } finally {
      database.mockRestore();
      redis.mockRestore();
    }
  });

  it('charges a retry after a refund anew, then replays it free', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    // An earlier attempt with this key was charged, then refunded because its PDF was not finished.
    const body = { version: 1, data: { number: '1' } };
    const { source } = generateSource('retry-me', {
      route: 'generate',
      templateId: id,
      version: 1,
      body,
    });
    await asWorkspace(
      ann.workspaceId,
      (sql) => sql`insert into credit_ledger (id, amount, kind, source) values
        (${Bun.randomUUIDv7()}, -1, 'debit', ${source}),
        (${Bun.randomUUIDv7()}, 1, 'refund', ${source})`,
    );
    const generate = async () => {
      const response = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
        body,
        headers: { 'idempotency-key': 'retry-me' },
      });
      expect(response.status).toBe(200);
      await response.arrayBuffer();
    };
    await generate();
    await generate();
    await Bun.sleep(100);
    expect(await balance(ann)).toBe(STARTING - 1);
    const sources = (await json(await ann.call(`${ws(ann)}/credits`))).entries.map(
      (e: { kind: string; source: string }) => `${e.kind} ${e.source}`,
    );
    expect(sources).toContain(`debit ${source}~1`);
  });

  it('counts the records of unfinished jobs, so parallel jobs cannot overdraw', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    // A job still queued holds all but one of the credits.
    await asWorkspace(
      ann.workspaceId,
      (
        sql,
      ) => sql`insert into generation_job (id, template_id, version_id, output, records, file_name)
        select ${Bun.randomUUIDv7()}, ${id}, v.id, 'zip', ${STARTING - 1}, 'x.zip'
        from template_version v where v.template_id = ${id}`,
    );
    const job = (records: number) =>
      ann.call(`${ws(ann)}/jobs`, {
        body: {
          templateId: id,
          version: 1,
          output: 'zip',
          records: Array.from({ length: records }, (_, i) => ({ number: String(i) })),
        },
      });
    const refused = await job(2);
    expect(refused.status).toBe(402);
    expect((await json(refused)).details).toMatchObject({
      balance: STARTING,
      needed: STARTING + 1,
    });
    expect((await job(1)).status).toBe(201);
  });

  it('charges a PDF whose client went away, and replays it free under its key', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const headers = { 'idempotency-key': 'gone-1' };
    const body = { version: 1, data: { number: '1' } };
    const cut = await ann.call(`${ws(ann)}/templates/${id}/generate`, { body, headers });
    expect(cut.status).toBe(200);
    await cut.body?.cancel();
    await Bun.sleep(300);
    expect(await balance(ann)).toBe(STARTING - 1);
    const again = await ann.call(`${ws(ann)}/templates/${id}/generate`, { body, headers });
    expect(again.status).toBe(200);
    await again.arrayBuffer();
    await Bun.sleep(100);
    expect(await balance(ann)).toBe(STARTING - 1);
  });

  it('refuses an Idempotency-Key reused for another request, on any route', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const headers = { 'idempotency-key': 'once' };
    const first = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: { number: '1' } },
      headers,
    });
    expect(first.status).toBe(200);
    await first.arrayBuffer();
    const other = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: { number: '2' } },
      headers,
    });
    expect(other.status).toBe(422);
    expect((await json(other)).code).toBe('IDEMPOTENCY_KEY_REUSED');
    const html = await ann.call(`${ws(ann)}/html/render`, {
      body: { document: { html: '<p>free?</p>' } },
      headers,
    });
    expect(html.status).toBe(422);
    await Bun.sleep(100);
    expect(await balance(ann)).toBe(STARTING - 1);
  });

  it('charges a job its pages once, when it finishes', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const started = await json(
      await ann.call(`${ws(ann)}/jobs`, {
        body: {
          templateId: id,
          version: 1,
          output: 'zip',
          records: [{ number: '1' }, { number: '2' }, { number: '3' }],
        },
      }),
    );
    expect((await finished(ann, started.id)).status).toBe('succeeded');
    expect(await balance(ann)).toBe(STARTING - 3);
    // A second debit of the same job (a redelivered completion) is impossible.
    await expect(
      asWorkspace(
        ann.workspaceId,
        (sql) =>
          sql`insert into credit_ledger (id, amount, kind, source) values (${Bun.randomUUIDv7()}, -3, 'debit', ${`job:${started.id}`})`,
      ),
    ).rejects.toThrow(/duplicate key/);
    expect(await balance(ann)).toBe(STARTING - 3);
    expect(await json(await ann.call(`${ws(ann)}/usage`))).toHaveLength(1);
  });

  it("refuses a job larger than the plan's record limit", async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const records = Array.from({ length: 101 }, (_, i) => ({ number: String(i) }));
    const refused = await ann.call(`${ws(ann)}/jobs`, {
      body: { templateId: id, version: 1, output: 'zip', records },
    });
    expect(refused.status).toBe(403);
    expect((await json(refused)).code).toBe('PLAN_LIMIT');
  });

  it('lets only platform admins grant credits', async () => {
    const ann = await signUp('Ann');
    const admin = await signUp('Root');
    const grant = (s: Session, workspaceId: string) =>
      s.call(`/v1/admin/workspaces/${workspaceId}/credits`, {
        body: { amount: 500, note: 'Pilot' },
      });
    expect((await grant(ann, ann.workspaceId)).status).toBe(403);
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    await sql`update "user" set role = 'admin' where id = ${admin.userId}`;
    await sql.close();
    const granted = await grant(admin, ann.workspaceId);
    expect(granted.status).toBe(201);
    expect((await json(granted)).balance).toBe(STARTING + 500);
    expect(await balance(ann)).toBe(STARTING + 500);
    expect((await grant(admin, Bun.randomUUIDv7())).status).toBe(404);
  });

  it('never changes or deletes a ledger or usage row', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const made = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: { number: '1' } },
    });
    await made.arrayBuffer();
    await Bun.sleep(100);
    for (const statement of [
      'update credit_ledger set amount = 1000000',
      'delete from credit_ledger',
      'update usage_event set pages = 0',
      'delete from usage_event',
    ]) {
      await expect(asWorkspace(ann.workspaceId, (sql) => sql.unsafe(statement))).rejects.toThrow(
        /insert-only/,
      );
    }
    expect(await balance(ann)).toBe(STARTING - 1);
  });
});
