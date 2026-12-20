// Scheduled generation (build item 5.2, adr/0168): schedules checked when made, claimed once when
// due, run from kept records or a data link. On a real port against PostgreSQL as the app role.
import { afterAll, describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { runWithContext, withTenant } from 'temenos';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';
import { schedulesService } from './schedules.service';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const invoice = {
  ...build.template(
    [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
    fonts,
  ),
  dataSchema: {
    type: 'object',
    required: ['number'],
    properties: {
      number: { type: 'string' },
      items: { type: 'array', items: { type: 'object', properties: { qty: { type: 'integer' } } } },
    },
  },
} as TemplateDocument;

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;
const inApp = <T>(fn: () => Promise<T>): Promise<T> => runWithContext(app, fn);

async function deployed(s: Session): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Invoice', template: invoice } }),
  );
  await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' });
  const put = await s.call(`${ws(s)}/templates/${created.id}/environments/production`, {
    method: 'PUT',
    body: { version: 1 },
  });
  expect(put.status).toBe(200);
  return created.id;
}

// A data link: CSV grouped by number, JSON, and a failing one.
const links = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/orders.csv')
      return new Response('number,qty\nA,1\nA,2\nB,3\n', {
        headers: { 'content-type': 'text/csv' },
      });
    if (path === '/orders.json') return Response.json({ records: [{ number: 'J-1' }] });
    return new Response('gone', { status: 404 });
  },
});
afterAll(() => links.stop(true));
const link = (path: string) => `http://127.0.0.1:${links.port}${path}`;

const get = async (s: Session, id: string) => json(await s.call(`${ws(s)}/schedules/${id}`));

describe.skipIf(!hasDatabase)('schedules', () => {
  it('checks the expression, the zone, the source and the template when made', async () => {
    const s = await signUp('Sid');
    const templateId = await deployed(s);
    const base = { name: 'Monthly', templateId, output: 'zip', records: [{ number: 'A' }] };
    for (const [body, code] of [
      [{ ...base, cron: '* * * * *' }, 'SCHEDULE_INVALID'],
      [{ ...base, cron: '0 9 * * *', timeZone: 'Mars/Base' }, 'SCHEDULE_INVALID'],
      [{ ...base, cron: '0 9 * * *', url: link('/orders.csv') }, 'SCHEDULE_INVALID'],
      [{ ...base, cron: '0 9 * * *', templateId: 'nope' }, 'NOT_FOUND'],
    ] as const) {
      const r = await s.call(`${ws(s)}/schedules`, { body });
      expect((await json(r)).code).toBe(code);
    }
    const r = await s.call(`${ws(s)}/schedules`, {
      body: { ...base, cron: '0 9 1 * *', timeZone: 'Asia/Kolkata' },
    });
    expect(r.status).toBe(201);
    const made = await json(r);
    expect(made).toMatchObject({
      source: 'records',
      records: 1,
      enabled: true,
      environment: 'production',
    });
    // 09:00 in India is 03:30 UTC, on the first of a month.
    expect(made.nextRunAt).toMatch(/-01T03:30:00\.000Z$/);
    expect(JSON.stringify(made)).not.toContain('"number"');
    const paused = await json(
      await s.call(`${ws(s)}/schedules/${made.id}`, { method: 'PATCH', body: { enabled: false } }),
    );
    expect(paused.nextRunAt).toBeNull();
    const viewer = await signUp('Val');
    await addMember(s, viewer, 'viewer');
    const as = { ...viewer, workspaceId: s.workspaceId };
    expect((await as.call(`${ws(s)}/schedules`)).status).toBe(200);
    expect(
      (await as.call(`${ws(s)}/schedules`, { body: { ...base, cron: '0 9 * * *' } })).status,
    ).toBe(403);
  });

  it('starts a due schedule once, then moves its next run', async () => {
    const s = await signUp('Due');
    const templateId = await deployed(s);
    const made = await json(
      await s.call(`${ws(s)}/schedules`, {
        body: {
          name: 'Daily',
          templateId,
          cron: '0 6 * * *',
          output: 'zip',
          records: [{ number: 'A' }, { number: 'B' }],
        },
      }),
    );
    const due = new Date(made.nextRunAt);
    await inApp(() => schedulesService.runDue(due));
    const after = await get(s, made.id);
    expect(after.lastJobId).toBeString();
    expect(after.lastError).toBeNull();
    expect(new Date(after.nextRunAt).getTime()).toBe(due.getTime() + 86_400_000);
    // The same minute again starts nothing more.
    await inApp(() => schedulesService.runDue(due));
    expect((await get(s, made.id)).lastJobId).toBe(after.lastJobId);
    const job = await json(await s.call(`${ws(s)}/jobs/${after.lastJobId}`));
    expect(job).toMatchObject({ records: 2, templateId });
    expect(job.fileName).toStartWith('Daily-');
  });

  it('runs from a data link: a spreadsheet with its mapping, JSON, and a failure recorded', async () => {
    const s = await signUp('Lin');
    const templateId = await deployed(s);
    const csv = await json(
      await s.call(`${ws(s)}/schedules`, {
        body: {
          name: 'From CSV',
          templateId,
          cron: '0 7 * * 1',
          output: 'merged',
          url: link('/orders.csv'),
          mapping: ['number', 'items[].qty'],
          groupBy: 0,
        },
      }),
    );
    expect(csv.source).toBe('url');
    const ran = await json(await s.call(`${ws(s)}/schedules/${csv.id}/run`, { method: 'POST' }));
    expect(ran.lastError).toBeNull();
    const job = await json(await s.call(`${ws(s)}/jobs/${ran.lastJobId}`));
    expect(job.records).toBe(2);
    // The next run is untouched by a run now.
    expect(ran.nextRunAt).toBe(csv.nextRunAt);

    const fromJson = await json(
      await s.call(`${ws(s)}/schedules`, {
        body: {
          name: 'From JSON',
          templateId,
          cron: '0 7 * * 1',
          output: 'zip',
          url: link('/orders.json'),
        },
      }),
    );
    const jsonRun = await json(
      await s.call(`${ws(s)}/schedules/${fromJson.id}/run`, { method: 'POST' }),
    );
    expect(jsonRun.lastJobId).toBeString();

    const broken = await json(
      await s.call(`${ws(s)}/schedules/${fromJson.id}`, {
        method: 'PATCH',
        body: { url: link('/gone') },
      }),
    );
    expect(broken.source).toBe('url');
    const failed = await json(
      await s.call(`${ws(s)}/schedules/${fromJson.id}/run`, { method: 'POST' }),
    );
    expect(failed.lastError).toMatchObject({ code: 'LINK_FAILED' });
    expect(failed.lastJobId).toBe(jsonRun.lastJobId);
    // Records that fail the data check: the job is refused, the reason kept.
    await s.call(`${ws(s)}/schedules/${fromJson.id}`, {
      method: 'PATCH',
      body: { records: [{ nope: 1 }] },
    });
    const invalid = await json(
      await s.call(`${ws(s)}/schedules/${fromJson.id}/run`, { method: 'POST' }),
    );
    expect(invalid.lastError).toMatchObject({ code: 'DATA_INVALID' });
    // Deleted: gone, and audited.
    expect((await s.call(`${ws(s)}/schedules/${fromJson.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await s.call(`${ws(s)}/schedules/${fromJson.id}`)).status).toBe(404);
    const audit = await json(await s.call(`${ws(s)}/audit-events?limit=100`));
    const actions = audit.events.map((e: { action: string }) => e.action);
    for (const a of ['schedule.created', 'schedule.updated', 'schedule.deleted', 'job.started']) {
      expect(actions).toContain(a);
    }
  });

  it('keeps schedules to their workspace', async () => {
    const a = await signUp('Own');
    const templateId = await deployed(a);
    const made = await json(
      await a.call(`${ws(a)}/schedules`, {
        body: {
          name: 'Mine',
          templateId,
          cron: '0 9 * * *',
          output: 'zip',
          records: [{ number: 'A' }],
        },
      }),
    );
    const b = await signUp('Oth');
    expect((await b.call(`${ws(b)}/schedules/${made.id}`)).status).toBe(404);
    const seen = await inApp(() => withTenant(b.workspaceId, () => schedulesService.list()));
    expect(seen).toEqual([]);
  });
});
