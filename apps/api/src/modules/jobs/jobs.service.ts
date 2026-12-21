import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type JsonValue, MOST_DATA_ERRORS, type PageloomError } from '@pageloom/core';
import { generationJob, templateVersion, workspaceSettings } from '@pageloom/db';
import { RenderError } from '@pageloom/engine';
import {
  type BulkOutput,
  MOST_MERGED_RECORDS,
  RecordError,
  renderBulk,
} from '@pageloom/worker/bulk';
import { createRenderPool, type RenderPool, RenderTimeout } from '@pageloom/worker/pool';
import { withStamp, withTestMark } from '@pageloom/worker/test-mark';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import {
  cron,
  HttpException,
  job,
  logger,
  NotFoundException,
  queue,
  type Static,
  storage,
  transaction,
  withTenant,
} from 'temenos';
import { isTest, pinned } from '../../common/api-key';
import { audit } from '../../common/audit';
import { eachWorkspace } from '../../common/each-workspace';
import { limit } from '../../common/entitlements';
import { HtmlProblems, isHtmlDocument, prepareOne } from '../../common/html';
import { pagesMade, refused } from '../../common/metrics';
import { prepareRender } from '../../common/prepare';
import { assertActive, suspensionOf } from '../../common/suspension';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { archiveService } from '../archive/archive.service';
import { connectorsService } from '../connectors/connectors.service';
import { CreditsError } from '../credits/credits.schema';
import { creditsService } from '../credits/credits.service';
import { deliveriesService } from '../deliveries/deliveries.service';
import { GenerateError, type PdfPost } from '../generate/generate.schema';
import { dataErrors, htmlErrors, postProcessing, safeFileName } from '../generate/generate.service';
import { templatesService } from '../templates/templates.service';
import { emitWebhook } from '../webhooks/webhooks.service';
import { type Job, JobError, type NewJob } from './jobs.schema';

type Row = typeof generationJob.$inferSelect;

const LINK_SECONDS = 15 * 60;
/** `done` is saved every this many records, so a client can show progress. */
const PROGRESS_EVERY = 100;

async function shape(row: Row, version: number): Promise<Static<typeof Job>> {
  const live = row.status === 'succeeded' && row.fileKey && (row.expiresAt ?? 0) > new Date();
  return {
    id: row.id,
    templateId: row.templateId,
    version,
    output: row.output as BulkOutput,
    status: row.status as Static<typeof Job>['status'],
    records: row.records,
    done: row.done,
    fileName: row.fileName,
    pages: row.pages,
    size: row.fileSize,
    error: (row.error as Record<string, unknown> | null) ?? null,
    test: row.test,
    deliverTo: row.deliverTo,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
    expiresAt: row.expiresAt,
    ...(live && {
      url: await storage.signedUrl(row.fileKey as string, { expiresIn: LINK_SECONDS }),
    }),
  };
}

const withVersion = () =>
  db
    .select({ job: generationJob, version: templateVersion.number })
    .from(generationJob)
    .innerJoin(templateVersion, eq(templateVersion.id, generationJob.versionId));

let pool: RenderPool | undefined;
/** The render threads of this process, started with its first job. */
const renderPool = () =>
  (pool ??= createRenderPool({ size: env.RENDER_THREADS, timeoutMs: env.RENDER_TIMEOUT_MS }));

/** Runs one job: renders every record, stores the file, and records the outcome. */
async function run({ workspaceId, jobId }: { workspaceId: string; jobId: string }) {
  await withTenant(workspaceId, async () => {
    let resend: string[] = [];
    const started = await transaction(async () => {
      const [found] = await db
        .select({
          job: generationJob,
          template: templateVersion.template,
          profile: templateVersion.profile,
          hash: templateVersion.hash,
          number: templateVersion.number,
        })
        .from(generationJob)
        .innerJoin(templateVersion, eq(templateVersion.id, generationJob.versionId))
        .where(eq(generationJob.id, jobId))
        .for('update', { of: generationJob });
      // Delivery is at least once: a job that already finished is left as it is (its deliveries
      // still waiting are queued again, in case the last run stopped before queueing them).
      if (found?.job.status === 'succeeded') {
        resend = await deliveriesService.waiting(jobId);
        return;
      }
      if (!found || found.job.status === 'failed') return;
      const [settings] = await db.select().from(workspaceSettings);
      await db
        .update(generationJob)
        .set({ status: 'running', startedAt: new Date(), done: 0 })
        .where(eq(generationJob.id, jobId));
      return {
        ...found,
        expiryDays: settings?.pdfExpiryDays ?? 30,
        archiveDays: settings?.archiveDays ?? null,
      };
    });
    if (!started) {
      await deliveriesService.queue(workspaceId, resend);
      return;
    }
    const { job: row } = started;
    let deliveries: string[] = [];
    // Only a job still running is finished: one the stuck-job sweep or `onFailure` gave up meanwhile
    // stays failed, and is neither charged nor reported twice. Answers whether it was finished.
    const finish = (values: Partial<Row>, also?: () => Promise<void>) =>
      transaction(async () => {
        const [updated] = await db
          .update(generationJob)
          .set({ ...values, finishedAt: new Date(), inputKey: null })
          .where(and(eq(generationJob.id, jobId), eq(generationJob.status, 'running')))
          .returning({ id: generationJob.id });
        if (!updated) return false;
        await also?.();
        if (values.status === 'failed') {
          const failure = values.error as { code: string; record?: number };
          await emitWebhook('job.failed', {
            jobId,
            templateId: row.templateId,
            code: failure.code,
            ...(failure.record !== undefined && { record: failure.record }),
          });
        }
        return true;
      });
    if (await suspensionOf(workspaceId)) {
      await finish({
        status: 'failed',
        error: { code: 'WORKSPACE_SUSPENDED', message: 'The workspace is suspended.' },
      });
      return;
    }
    const input = row.inputKey ? await storage.get(row.inputKey) : null;
    if (!input) {
      await finish({
        status: 'failed',
        error: { code: 'INPUT_MISSING', message: 'The records are gone.' },
      });
      return;
    }
    const stored = JSON.parse(await input.text()) as
      | JsonValue[]
      | { records: JsonValue[]; pdf: Static<typeof PdfPost> };
    const records = Array.isArray(stored) ? stored : stored.records;
    const post = Array.isArray(stored) ? {} : await postProcessing(stored.pdf);
    const dir = await mkdtemp(join(tmpdir(), 'pageloom-job-'));
    try {
      // Named by type: Bun gives the file its type from the extension, and storage checks it.
      const path = join(dir, row.output === 'zip' ? 'out.zip' : 'out.pdf');
      const now = new Date();
      const saved = JSON.parse(started.template);
      // An HTML template becomes a v2 template per record (adr/0145); a designed one's images
      // become bytes once for the whole job (adr/0143).
      const html = isHtmlDocument(saved);
      const prepared = html
        ? { template: {}, records, images: [], fonts: [], pdfs: [] }
        : await prepareRender(saved, records);
      const parsed = prepared.template;
      const marked = (template: unknown) => {
        const stamped = post.stamp ? withStamp(template, post.stamp) : template;
        return row.test ? withTestMark(stamped) : stamped;
      };
      const recordInput = html
        ? async (i: number) => {
            let one: Awaited<ReturnType<typeof prepareOne>>;
            try {
              one = await prepareOne(saved, records[i] ?? null);
            } catch (error) {
              if (!(error instanceof HtmlProblems)) throw error;
              throw new RenderError(htmlErrors(error));
            }
            return {
              key: `${started.hash}:${i}${row.test ? ':test' : ''}`,
              template: marked(one.template),
              data: one.data as JsonValue,
              images: one.images,
              fonts: one.fonts,
              pdfs: one.pdfs,
            };
          }
        : undefined;
      const result = await renderBulk(path, {
        recordInput,
        images: prepared.images,
        fonts: prepared.fonts,
        pdfs: prepared.pdfs,
        // A test key's job is free and marked on every page (adr/0141).
        template: marked(parsed),
        post: post.output,
        profile: started.profile,
        now,
        records: prepared.records as JsonValue[],
        output: row.output as BulkOutput,
        nameField: row.nameField ?? undefined,
        maxPages: env.GENERATE_MAX_PAGES,
        pool: renderPool(),
        templateKey: row.test ? `${started.hash}:test` : started.hash,
        onProgress: async (done) => {
          if (done % PROGRESS_EVERY !== 0 || done === records.length) return;
          await transaction(() =>
            db.update(generationJob).set({ done }).where(eq(generationJob.id, jobId)),
          );
        },
      });
      const stored = await storage.put(Bun.file(path), {
        folder: 'outputs',
        allow: [row.output === 'zip' ? 'application/zip' : 'application/pdf'],
      });
      // A workspace with an archive keeps a copy of live outputs for its retention (adr/0187).
      if (started.archiveDays !== null && !row.test) {
        await archiveService.keep({
          file: Bun.file(path),
          contentType: row.output === 'zip' ? 'application/zip' : 'application/pdf',
          fileName: `job-${jobId}.${row.output === 'zip' ? 'zip' : 'pdf'}`,
          pages: result.pages,
          days: started.archiveDays,
          source: 'job',
          sourceId: jobId,
          templateId: row.templateId,
          version: started.number,
          now,
        });
      }
      const finished = await finish(
        {
          status: 'succeeded',
          done: records.length,
          fileKey: stored.key,
          fileSize: stored.size,
          pages: result.pages,
          expiresAt: new Date(now.getTime() + started.expiryDays * 86_400_000),
        },
        // Charged in the same transaction that marks it succeeded, once per job (adr/0138).
        async () => {
          deliveries = await deliveriesService.record(jobId, row.deliverTo);
          await creditsService.record(
            {
              source: `job:${jobId}`,
              pages: result.pages,
              templateId: row.templateId,
              version: started.number,
              test: row.test,
            },
            { debit: true },
          );
          pagesMade.inc({ kind: 'job', mode: row.test ? 'test' : 'live' }, result.pages);
          await emitWebhook('job.succeeded', {
            jobId,
            templateId: row.templateId,
            version: started.number,
            output: row.output,
            records: records.length,
            pages: result.pages,
          });
        },
      );
      if (!finished) {
        // Given up while it ran: the file is nobody's.
        await storage.delete(stored.key).catch(() => {});
        return;
      }
      // After the commit; a job delivered again (below) queues any that were missed.
      await deliveriesService.queue(workspaceId, deliveries);
    } catch (error) {
      // An image that cannot be used fails the job for good, with its data path (adr/0143).
      if (error instanceof HttpException && error.code === 'IMAGE_REJECTED') {
        await finish({
          status: 'failed',
          error: {
            code: 'IMAGE_REJECTED',
            message: error.message,
            reason: (error.details as { code?: string } | undefined)?.code,
            path: (error.details as { path?: string } | undefined)?.path,
          },
        });
      } else if (!(error instanceof RecordError) && !(error instanceof RenderError)) {
        // Anything else is tried again.
        throw error;
      } else if (error instanceof RecordError && error.error instanceof RenderTimeout) {
        await finish({
          status: 'failed',
          error: {
            code: 'RENDER_TIMEOUT',
            message: `A record took longer than ${env.RENDER_TIMEOUT_MS} ms.`,
            record: error.record,
          },
        });
      } else {
        // A record the engine refuses fails the job for good.
        const refused = error instanceof RecordError ? error : undefined;
        const errors = refused
          ? (refused.error as RenderError).errors
          : (error as RenderError).errors;
        await finish({
          status: 'failed',
          error: {
            code: 'RENDER_FAILED',
            message: errors[0]?.message ?? 'The document could not be rendered.',
            ...(refused && { record: refused.record }),
            errors,
          },
        });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    if (row.inputKey) await storage.delete(row.inputKey);
  });
}

/** The render job: the api adds it; the worker runs it (adr/0136). */
export const renderJob = job('render-bulk', run, {
  retry: { attempts: 3, backoff: 'exponential', delay: 30 },
  // The last try failed (temenos 1.8), or the queue gave the job up after its worker died twice
  // (temenos 1.10): the job fails now instead of waiting for the stuck-job sweep. The error is not
  // stored or logged: it may quote document data.
  onFailure: lastTryFailed,
});

/** BullMQ's error for a job whose worker died mid-try too often (temenos ADR-142). */
const STALLED = /stalled more than allowable limit/;

/**
 * `onFailure` of the render job (in its workspace, whoever added it: a request or a schedule). A job
 * the queue gave up because its worker died fails with `JOB_ABANDONED`, as the stuck-job sweep does.
 */
export function lastTryFailed(
  { workspaceId, jobId }: { workspaceId: string; jobId: string },
  error?: Error,
) {
  const [code, message] =
    error && STALLED.test(error.message)
      ? ['JOB_ABANDONED', 'The job stopped after its last try.']
      : ['JOB_FAILED', 'The job failed after its last try.'];
  return withTenant(workspaceId, () => giveUp(jobId, new Date(), code, message));
}

/**
 * Fails a job that is still queued or running: its records are deleted, `job.failed` is sent and
 * nothing is charged. A job that already finished is left as it is. Call inside its workspace.
 */
async function giveUp(jobId: string, now: Date, code: string, message: string): Promise<boolean> {
  const found = await transaction(async () => {
    const [row] = await db
      .select({ templateId: generationJob.templateId, inputKey: generationJob.inputKey })
      .from(generationJob)
      .where(and(eq(generationJob.id, jobId), inArray(generationJob.status, ['queued', 'running'])))
      .for('update');
    if (!row) return undefined;
    await db
      .update(generationJob)
      .set({ status: 'failed', finishedAt: now, inputKey: null, error: { code, message } })
      .where(eq(generationJob.id, jobId));
    await emitWebhook('job.failed', { jobId, templateId: row.templateId, code });
    return row;
  });
  if (found?.inputKey) await storage.delete(found.inputKey).catch(() => {});
  return found !== undefined;
}

/** A job running this long has been given up by its worker (adr/0150). */
export const STUCK_AFTER_MS = 2 * 3600 * 1000;

/**
 * Fails the jobs left `running` by a worker that died mid-try. `onFailure` covers a last try that
 * threw and, since temenos 1.10, a job BullMQ gave up as stalled; this sweep is the backstop for a
 * crash before `onFailure` ran. Their records are deleted and `job.failed` is sent; nothing is charged.
 */
export async function failStuckJobs(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - STUCK_AFTER_MS);
  return eachWorkspace('fail-stuck-jobs', async () => {
    const stuck = await transaction(() =>
      db
        .select({ id: generationJob.id })
        .from(generationJob)
        .where(and(eq(generationJob.status, 'running'), lt(generationJob.startedAt, before))),
    );
    let count = 0;
    for (const row of stuck) {
      if (await giveUp(row.id, now, 'JOB_ABANDONED', 'The job stopped after its last try.')) {
        count += 1;
      }
    }
    return count;
  });
}

/** A job still queued this long may never have reached the queue (Redis down when it was added). */
export const WAITING_AFTER_MS = 15 * 60 * 1000;

/**
 * Adds the jobs left `queued` for a while to the queue again. The job's id is its queue key, so one
 * that is still waiting in the queue is not added twice. A job queued past STUCK_AFTER_MS fails
 * (`JOB_ABANDONED`), so its credit reservation is released.
 */
export async function requeueWaitingJobs(now = new Date()): Promise<number> {
  const waiting = new Date(now.getTime() - WAITING_AFTER_MS);
  const abandoned = new Date(now.getTime() - STUCK_AFTER_MS);
  return eachWorkspace('requeue-waiting-jobs', async (workspaceId) => {
    const rows = await transaction(() =>
      db
        .select({ id: generationJob.id, createdAt: generationJob.createdAt })
        .from(generationJob)
        .where(and(eq(generationJob.status, 'queued'), lt(generationJob.createdAt, waiting))),
    );
    let count = 0;
    for (const row of rows) {
      if (row.createdAt < abandoned) {
        await giveUp(row.id, now, 'JOB_ABANDONED', 'The job never started.');
      } else {
        await queue.add(renderJob, { workspaceId, jobId: row.id }, { key: row.id });
        count += 1;
      }
    }
    return count;
  });
}

export const failStuckJobsCron = cron(
  'fail-stuck-jobs',
  '*/15 * * * *',
  async function failStuck() {
    await failStuckJobs();
    await requeueWaitingJobs();
  },
);

// The records are kept only encrypted, and only until the job has run (docs/design/backend.md,
// "Privacy"). They are never logged.
/** A job's records: sent, or read now from a data connector (adr/0223). Reading is never billed. */
async function recordsOf(body: Static<typeof NewJob>): Promise<unknown[]> {
  if ((body.records === undefined) === (body.connector === undefined)) {
    throw JobError.RECORDS_REQUIRED();
  }
  if (body.records) return body.records;
  const { id, ...options } = body.connector as NonNullable<typeof body.connector>;
  const version = await templatesService.resolve(body.templateId, pinned(body));
  const { records } = await connectorsService.read(id, version.template, options);
  if (records.length === 0) throw JobError.NO_RECORDS();
  return records;
}

export const jobsService = {
  async create(workspaceId: string, userId: string | null, given: Static<typeof NewJob>) {
    await assertActive(workspaceId);
    const body = { ...given, records: await recordsOf(given) };
    if (body.output === 'merged' && body.records.length > MOST_MERGED_RECORDS) {
      throw JobError.MERGED_TOO_MANY();
    }
    const most = await limit(workspaceId, 'jobRecords');
    if (most !== null && body.records.length > most) {
      throw CreditsError.PLAN_LIMIT(`This plan allows at most ${most} records in one job.`);
    }
    const version = await templatesService.resolve(body.templateId, pinned(body));
    const test = isTest();
    // Every record is checked before anything is queued (or billed); the first 100 problems are listed.
    const invalid: PageloomError[] = [];
    for (let i = 0; i < body.records.length && invalid.length < MOST_DATA_ERRORS; i += 1) {
      for (const error of dataErrors(version.template, body.records[i])) {
        invalid.push({
          ...error,
          path: `records[${i}]${error.path === '$' ? '' : error.path?.startsWith('[') ? error.path : `.${error.path}`}`,
        });
      }
    }
    if (invalid.length > 0) {
      refused.inc({ code: 'DATA_INVALID' });
      throw GenerateError.DATA_INVALID(undefined, {
        details: { errors: invalid.slice(0, MOST_DATA_ERRORS) },
      });
    }
    if (
      body.output === 'merged' &&
      (body.pdf?.password || body.pdf?.prepend?.length || body.pdf?.append?.length)
    ) {
      throw GenerateError.OUTPUT_INVALID(
        'A merged job takes a watermark only; passwords, prepend and append need zip.',
      );
    }
    // A job's body is stored until it runs, and a private key is never stored (adr/0177).
    if (body.pdf?.signature) {
      throw GenerateError.OUTPUT_INVALID('pdf.signature: only on a direct generate, not in a job.');
    }
    // Checked now, so a missing PDF is refused before anything is queued.
    await postProcessing(body.pdf);
    const deliverTo = await deliveriesService.checkTargets(body.deliverTo);
    // At least one page per record; the job's real pages are charged when it finishes.
    if (!test) await creditsService.require(body.records.length);
    const id = Bun.randomUUIDv7();
    const input = await storage.put(
      // The records, and the post-processing with its password, only ever stored encrypted.
      new Blob(
        [JSON.stringify(body.pdf ? { records: body.records, pdf: body.pdf } : body.records)],
        { type: 'application/json' },
      ),
      { folder: 'inputs', pii: true },
    );
    const row = await transaction(async () => {
      if (!test) {
        await creditsService.reserve(body.records.length, async () => {
          const [open] = await db
            .select({ records: sql<number>`coalesce(sum(${generationJob.records}), 0)::int` })
            .from(generationJob)
            .where(
              and(
                eq(generationJob.test, false),
                inArray(generationJob.status, ['queued', 'running']),
              ),
            );
          return open?.records ?? 0;
        });
      }
      const [found] = await db
        .select({ id: templateVersion.id })
        .from(templateVersion)
        .where(
          and(
            eq(templateVersion.templateId, body.templateId),
            eq(templateVersion.number, version.number),
          ),
        );
      const [inserted] = await db
        .insert(generationJob)
        .values({
          id,
          templateId: body.templateId,
          versionId: (found as { id: string }).id,
          output: body.output,
          records: body.records.length,
          nameField: body.nameField ?? null,
          fileName: safeFileName(body.fileName ?? 'documents').replace(
            /\.pdf$/i,
            body.output === 'zip' ? '.zip' : '.pdf',
          ),
          inputKey: input.key,
          createdBy: userId,
          test,
          deliverTo,
        })
        .returning();
      // The records are document data: only their count is recorded.
      await audit({
        action: 'job.started',
        target: { type: 'job', id },
        changes: {
          template: { after: body.templateId },
          version: { after: version.number },
          records: { after: body.records.length },
          output: { after: body.output },
          ...(deliverTo.length > 0 && { deliverTo: { after: deliverTo } }),
        },
      });
      return inserted as Row;
    }).catch(async (error: unknown) => {
      // Refused (402) or failed: the records stored above belong to no job.
      await storage.delete(input.key).catch(() => {});
      throw error;
    });
    try {
      await queue.add(renderJob, { workspaceId, jobId: id }, { key: id });
    } catch (error) {
      // The job is saved; the queued-job sweep adds it again (requeueWaitingJobs).
      logger.warn('render job not queued; the sweep will add it', {
        jobId: id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return shape(row, version.number);
  },

  async get(jobId: string) {
    const found = await transaction(() => withVersion().where(eq(generationJob.id, jobId)));
    const [first] = found;
    if (!first) throw new NotFoundException('Job not found');
    return shape(first.job, first.version);
  },

  async list() {
    const rows = await transaction(() =>
      withVersion().orderBy(desc(generationJob.createdAt)).limit(50),
    );
    return Promise.all(rows.map((r) => shape(r.job, r.version)));
  },
};
