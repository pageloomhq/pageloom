// Bulk jobs (build item 3.3): records stored encrypted, rendered by the render job, the file kept
// in storage behind a signed link. On a real port against PostgreSQL as the app role; with no
// queue plugin the job runs in this process.

import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { unzipSync } from 'fflate';
import { runWithContext } from 'temenos';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';
import { failStuckJobs, lastTryFailed, requeueWaitingJobs } from './jobs.service';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const invoice: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  fonts,
);

const jobs = (s: Session) => `/v1/workspaces/${s.workspaceId}/jobs`;

async function published(s: Session): Promise<string> {
  const base = `/v1/workspaces/${s.workspaceId}/templates`;
  const created = await json(await s.call(base, { body: { name: 'Invoice', template: invoice } }));
  expect((await s.call(`${base}/${created.id}/publish`, { method: 'POST' })).status).toBe(201);
  return created.id;
}

async function finished(s: Session, id: string) {
  const end = Date.now() + 4_000;
  for (;;) {
    const job = await json(await s.call(`${jobs(s)}/${id}`));
    if (job.status === 'succeeded' || job.status === 'failed' || Date.now() > end) return job;
    await Bun.sleep(100);
  }
}

describe.skipIf(!hasDatabase)('jobs', () => {
  it('renders one PDF per record into a zip behind a signed link', async () => {
    const ann = await signUp('Ann');
    const templateId = await published(ann);
    const started = await ann.call(jobs(ann), {
      body: {
        templateId,
        version: 1,
        output: 'zip',
        records: [{ number: 'A-1' }, { number: 'A-2' }, { number: 'A-3' }],
        nameField: 'number',
        fileName: 'march',
      },
    });
    expect(started.status).toBe(201);
    const job = await json(started);
    expect(job).toMatchObject({
      status: 'queued',
      records: 3,
      output: 'zip',
      fileName: 'march.zip',
    });
    const done = await finished(ann, job.id);
    expect(done).toMatchObject({ status: 'succeeded', done: 3, pages: 3, error: null });
    expect(typeof done.url).toBe('string');
    // A presigned bucket link, or the app's own signed link when files are on local disk.
    const file = done.url.startsWith('http') ? await fetch(done.url) : await ann.call(done.url);
    expect(file.status).toBe(200);
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    expect(Object.keys(entries)).toEqual(['A-1.pdf', 'A-2.pdf', 'A-3.pdf']);
    const list = await json(await ann.call(jobs(ann)));
    expect(list.map((j: { id: string }) => j.id)).toEqual([job.id]);
  });

  it('merges records into one PDF', async () => {
    const ann = await signUp('Ann');
    const templateId = await published(ann);
    const job = await json(
      await ann.call(jobs(ann), {
        body: {
          templateId,
          version: 1,
          output: 'merged',
          records: [{ number: '1' }, { number: '2' }],
        },
      }),
    );
    const done = await finished(ann, job.id);
    expect(done).toMatchObject({ status: 'succeeded', pages: 2, fileName: 'documents.pdf' });
  });

  it('fails a job whose record cannot be rendered, naming the record', async () => {
    const ann = await signUp('Ann');
    const base = `/v1/workspaces/${ann.workspaceId}/templates`;
    const long = build.template(
      [build.section(Array.from({ length: 400 }, (_, i) => build.paragraph(`Line ${i}`)))],
      fonts,
    );
    const created = await json(await ann.call(base, { body: { name: 'Long', template: long } }));
    await ann.call(`${base}/${created.id}/publish`, { method: 'POST' });
    const job = await json(
      await ann.call(jobs(ann), {
        body: { templateId: created.id, version: 1, output: 'zip', records: [{}] },
      }),
    );
    const done = await finished(ann, job.id);
    expect(done.status).toBe('failed');
    expect(done.error).toMatchObject({ code: 'RENDER_FAILED', record: 0 });
    expect(done.error.errors[0].code).toBe('render.page_limit');
    expect(done.url).toBeUndefined();
  });

  it('refuses a merged file of too many records, and viewers and strangers', async () => {
    const ann = await signUp('Ann');
    const templateId = await published(ann);
    const many = await ann.call(jobs(ann), {
      body: {
        templateId,
        version: 1,
        output: 'merged',
        records: Array.from({ length: 101 }, () => ({})),
      },
    });
    expect(many.status).toBe(422);
    expect((await json(many)).code).toBe('MERGED_TOO_MANY');
    const vic = await signUp('Vic');
    await addMember(ann, vic, 'viewer');
    const viewer = { ...vic, workspaceId: ann.workspaceId };
    const body = { templateId, version: 1, output: 'zip', records: [{}] };
    expect((await viewer.call(jobs(viewer), { body })).status).toBe(403);
    expect((await viewer.call(jobs(viewer))).status).toBe(200);
    const eve = await signUp('Eve');
    const stranger = { ...eve, workspaceId: ann.workspaceId };
    expect((await stranger.call(jobs(stranger), { body })).status).toBe(404);
  });
});

describe.skipIf(!hasDatabase)('stuck jobs', () => {
  it('fails a job whose worker gave up, once, without charging it', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const { SQL } = await import('bun');
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    const jobId = Bun.randomUUIDv7();
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
      await tx`insert into generation_job (id, template_id, version_id, output, records, file_name, status, started_at)
        select ${jobId}, ${id}, v.id, 'zip', 3, 'x.zip', 'running', now() - interval '3 hours'
        from template_version v where v.template_id = ${id}`;
    });
    await sql.close();
    const before = (await json(await ann.call(`/v1/workspaces/${ann.workspaceId}/credits`)))
      .balance;
    for (let run = 0; run < 2; run += 1) {
      // As the cron runs it: work of the app outside a request.
      await runWithContext(app, () => failStuckJobs());
    }
    const job = await json(await ann.call(`${jobs(ann)}/${jobId}`));
    expect(job).toMatchObject({ status: 'failed', error: { code: 'JOB_ABANDONED' } });
    const after = (await json(await ann.call(`/v1/workspaces/${ann.workspaceId}/credits`))).balance;
    expect(after).toBe(before);
  }, 60_000);
});

describe.skipIf(!hasDatabase)('jobs that never reached the queue', () => {
  it('adds a waiting job to the queue again and fails one waiting for hours', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const { SQL } = await import('bun');
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    const waiting = Bun.randomUUIDv7();
    const old = Bun.randomUUIDv7();
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
      for (const [jobId, age] of [
        [waiting, '20 minutes'],
        [old, '3 hours'],
      ] as const) {
        await tx`insert into generation_job (id, template_id, version_id, output, records, file_name, status, created_at)
          select ${jobId}, ${id}, v.id, 'zip', 1, 'x.zip', 'queued', now() - ${age}::interval
          from template_version v where v.template_id = ${id}`;
      }
    });
    await sql.close();
    expect(await runWithContext(app, () => requeueWaitingJobs())).toBeGreaterThanOrEqual(1);
    // It ran (its records were never stored, so it fails as such rather than waiting forever).
    expect(await finished(ann, waiting)).toMatchObject({
      status: 'failed',
      error: { code: 'INPUT_MISSING' },
    });
    const gone = await json(await ann.call(`${jobs(ann)}/${old}`));
    expect(gone).toMatchObject({ status: 'failed', error: { code: 'JOB_ABANDONED' } });
  }, 60_000);
});

describe.skipIf(!hasDatabase)('last try', () => {
  it('fails the job when its last try throws, once, without charging it', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const { SQL } = await import('bun');
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    const jobId = Bun.randomUUIDv7();
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
      await tx`insert into generation_job (id, template_id, version_id, output, records, file_name, status, started_at)
        select ${jobId}, ${id}, v.id, 'zip', 3, 'x.zip', 'running', now()
        from template_version v where v.template_id = ${id}`;
    });
    await sql.close();
    const before = (await json(await ann.call(`/v1/workspaces/${ann.workspaceId}/credits`)))
      .balance;
    // As the queue runs it, and again when delivered twice.
    const payload = { workspaceId: ann.workspaceId, jobId };
    expect(await runWithContext(app, () => lastTryFailed(payload))).toBe(true);
    expect(await runWithContext(app, () => lastTryFailed(payload))).toBe(false);
    const job = await json(await ann.call(`${jobs(ann)}/${jobId}`));
    expect(job).toMatchObject({ status: 'failed', error: { code: 'JOB_FAILED' } });
    const after = (await json(await ann.call(`/v1/workspaces/${ann.workspaceId}/credits`))).balance;
    expect(after).toBe(before);
  }, 60_000);

  it('fails a job the queue gave up as stalled with JOB_ABANDONED', async () => {
    const ann = await signUp('Bea');
    const id = await published(ann);
    const { SQL } = await import('bun');
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    const jobId = Bun.randomUUIDv7();
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
      await tx`insert into generation_job (id, template_id, version_id, output, records, file_name, status, started_at)
        select ${jobId}, ${id}, v.id, 'zip', 3, 'x.zip', 'running', now()
        from template_version v where v.template_id = ${id}`;
    });
    await sql.close();
    // The error @temenosjs/bullmq passes on when BullMQ gives a job up as stalled.
    const stalled = new Error('job stalled more than allowable limit');
    const payload = { workspaceId: ann.workspaceId, jobId };
    expect(await runWithContext(app, () => lastTryFailed(payload, stalled))).toBe(true);
    const job = await json(await ann.call(`${jobs(ann)}/${jobId}`));
    expect(job).toMatchObject({ status: 'failed', error: { code: 'JOB_ABANDONED' } });
  }, 60_000);
});
