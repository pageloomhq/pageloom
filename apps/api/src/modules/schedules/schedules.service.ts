// Scheduled generation (build item 5.2, adr/0168): a bulk job started on a cron schedule from kept
// records or a data link. A minutely cron claims each due schedule (moving its next run first, so
// a run is never started twice) and starts the job as the schedule's maker would.
import { organization, schedule } from '@pageloom/db';
import { checkUrl, safeFetch } from '@pageloom/net';
import { and, asc, eq, isNotNull, lte } from 'drizzle-orm';
import { cron, logger, type Static, transaction, withTenant } from 'temenos';
import { decrypt, encrypt } from 'temenos/crypto';
import { audit, diff } from '../../common/audit';
import { CronError, checkTimeZone, nextRun, parseCron } from '../../common/cron';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { deliveriesService } from '../deliveries/deliveries.service';
import { jobsService } from '../jobs/jobs.service';
import { spreadsheetsService } from '../spreadsheets/spreadsheets.service';
import { templatesService } from '../templates/templates.service';
import { emitWebhook } from '../webhooks/webhooks.service';
import type { NewSchedule, ScheduleChanges, Schedule as ScheduleView } from './schedules.schema';
import { ScheduleError } from './schedules.schema';

type Row = typeof schedule.$inferSelect;

/** Bytes a data link may answer with. */
const MOST_LINK_BYTES = 10 * 1024 * 1024;

function view(row: Row): Static<typeof ScheduleView> {
  let records: number | null = null;
  if (row.records) {
    try {
      records = (JSON.parse(decrypt(row.records)) as unknown[]).length;
    } catch {
      records = null;
    }
  }
  return {
    id: row.id,
    name: row.name,
    templateId: row.templateId,
    environment: row.environment,
    cron: row.cron,
    timeZone: row.timeZone,
    source: row.source as 'records' | 'url',
    url: row.url,
    records,
    sheet: row.sheet,
    mapping: row.mapping ?? null,
    groupBy: row.groupBy,
    output: row.output,
    nameField: row.nameField,
    fileName: row.fileName,
    enabled: row.enabled,
    deliverTo: row.deliverTo,
    nextRunAt: row.nextRunAt,
    lastRunAt: row.lastRunAt,
    lastJobId: row.lastJobId,
    lastError: row.lastError ?? null,
    createdAt: row.createdAt,
  };
}

/** The next run, checking the expression and the zone (400 when either is wrong). */
function planned(
  expression: string,
  zone: string,
  enabled: boolean,
  now = new Date(),
): Date | null {
  try {
    checkTimeZone(zone);
    const parsed = parseCron(expression);
    return enabled ? nextRun(parsed, zone, now) : null;
  } catch (error) {
    if (error instanceof CronError) throw ScheduleError.SCHEDULE_INVALID(error.message);
    throw error;
  }
}

async function checkedLink(url: string): Promise<string> {
  try {
    const { url: parsed } = await checkUrl(url, { allowPrivate: env.ASSET_ALLOW_PRIVATE });
    if (parsed.protocol !== 'https:' && !env.ASSET_ALLOW_PRIVATE) {
      throw ScheduleError.SCHEDULE_INVALID('The data link must be https.');
    }
    return parsed.toString();
  } catch (error) {
    if (error instanceof Error && error.name === 'SafeFetchError') {
      throw ScheduleError.SCHEDULE_INVALID(`The data link cannot be used: ${error.message}`);
    }
    throw error;
  }
}

async function row(id: string): Promise<Row> {
  const [found] = await transaction(() => db.select().from(schedule).where(eq(schedule.id, id)));
  if (!found) throw ScheduleError.SCHEDULE_NOT_FOUND();
  return found;
}

class RunError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The records of one run: kept ones, or the data link's answer. */
async function recordsOf(found: Row): Promise<unknown[]> {
  if (found.source === 'records') return JSON.parse(decrypt(found.records as string)) as unknown[];
  let response: Awaited<ReturnType<typeof safeFetch>>;
  try {
    response = await safeFetch(found.url as string, {
      maxBytes: MOST_LINK_BYTES,
      timeoutMs: 15_000,
      redirects: 3,
      headers: { 'user-agent': 'pageloom-fetcher/1.0' },
      allowPrivate: env.ASSET_ALLOW_PRIVATE,
    });
  } catch (error) {
    throw new RunError(
      'LINK_FAILED',
      `The data link could not be fetched: ${(error as Error).message}`,
    );
  }
  if (response.status < 200 || response.status >= 300) {
    throw new RunError('LINK_FAILED', `The data link answered ${response.status}.`);
  }
  const bytes = response.body;
  const type = response.headers.get('content-type') ?? '';
  const first = bytes.find(
    (b) =>
      b !== 0x20 &&
      b !== 0x0a &&
      b !== 0x0d &&
      b !== 0x09 &&
      b !== 0xef &&
      b !== 0xbb &&
      b !== 0xbf,
  );
  if (type.includes('json') || first === 0x5b || first === 0x7b) {
    let value: unknown;
    try {
      value = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new RunError('LINK_INVALID', 'The data link did not answer valid JSON.');
    }
    const list = Array.isArray(value) ? value : (value as { records?: unknown })?.records;
    if (!Array.isArray(list)) {
      throw new RunError(
        'LINK_INVALID',
        'The JSON is neither a list of records nor { "records": [...] }.',
      );
    }
    return list;
  }
  const version = await templatesService.resolve(found.templateId, {
    environment: found.environment as 'production' | 'staging',
  });
  return spreadsheetsService.records(bytes, version.template, {
    sheet: found.sheet ?? undefined,
    mapping: found.mapping ?? undefined,
    groupBy: found.groupBy ?? undefined,
  }).records;
}

/** Starts one run's job; records the outcome on the schedule. Never throws. */
async function run(workspaceId: string, found: Row, now: Date): Promise<string | null> {
  let jobId: string | null = null;
  let failure: { code: string; message: string } | null = null;
  try {
    const records = await recordsOf(found);
    if (records.length === 0)
      throw new RunError('NO_RECORDS', 'There were no records to generate.');
    const job = await jobsService.create(workspaceId, found.createdBy, {
      templateId: found.templateId,
      environment: found.environment as 'production' | 'staging',
      output: found.output as 'zip' | 'merged',
      records,
      ...(found.nameField && { nameField: found.nameField }),
      fileName: found.fileName ?? `${found.name} ${now.toISOString().slice(0, 10)}`,
      ...(found.deliverTo.length > 0 && { deliverTo: found.deliverTo }),
    });
    jobId = job.id;
  } catch (error) {
    const e = error as { code?: unknown; message?: unknown };
    failure = {
      code: typeof e.code === 'string' ? e.code : 'RUN_FAILED',
      message: typeof e.message === 'string' ? e.message.slice(0, 500) : 'The run failed.',
    };
    logger.warn('scheduled run failed', { scheduleId: found.id, code: failure.code });
  }
  await transaction(async () => {
    await db
      .update(schedule)
      .set({
        lastRunAt: now,
        lastJobId: jobId ?? found.lastJobId,
        lastError: failure,
        updatedAt: now,
      })
      .where(eq(schedule.id, found.id));
    if (failure) await emitWebhook('schedule.failed', { scheduleId: found.id, code: failure.code });
  });
  return jobId;
}

export const schedulesService = {
  async list() {
    const rows = await transaction(() =>
      db.select().from(schedule).orderBy(asc(schedule.createdAt)),
    );
    return rows.map(view);
  },

  async get(id: string) {
    return view(await row(id));
  },

  async create(userId: string, body: Static<typeof NewSchedule>) {
    if ((body.records === undefined) === (body.url === undefined)) {
      throw ScheduleError.SCHEDULE_INVALID('Give either records or url.');
    }
    // Refuses an unknown template with 404 before anything is kept.
    await templatesService.get(body.templateId);
    const timeZone = body.timeZone ?? 'UTC';
    const enabled = body.enabled ?? true;
    const nextRunAt = planned(body.cron, timeZone, enabled);
    const url = body.url === undefined ? null : await checkedLink(body.url);
    const deliverTo = await deliveriesService.checkTargets(body.deliverTo);
    const id = Bun.randomUUIDv7();
    const [created] = await transaction(async () => {
      const inserted = await db
        .insert(schedule)
        .values({
          id,
          name: body.name,
          templateId: body.templateId,
          environment: body.environment ?? 'production',
          cron: body.cron.trim(),
          timeZone,
          source: url ? 'url' : 'records',
          records: body.records ? encrypt(JSON.stringify(body.records)) : null,
          url,
          sheet: body.sheet ?? null,
          mapping: body.mapping ?? null,
          groupBy: body.groupBy ?? null,
          output: body.output,
          nameField: body.nameField ?? null,
          fileName: body.fileName ?? null,
          enabled,
          deliverTo,
          nextRunAt,
          createdBy: userId,
        })
        .returning();
      // The records are document data: only their count is recorded.
      await audit({
        action: 'schedule.created',
        target: { type: 'schedule', id },
        changes: {
          name: { after: body.name },
          template: { after: body.templateId },
          cron: { after: body.cron },
          timeZone: { after: timeZone },
          source: { after: url ? 'url' : 'records' },
        },
      });
      return inserted;
    });
    return view(created as Row);
  },

  async update(id: string, body: Static<typeof ScheduleChanges>) {
    const before = await row(id);
    if (body.records !== undefined && body.url !== undefined) {
      throw ScheduleError.SCHEDULE_INVALID('Give either records or url.');
    }
    const cronText = body.cron?.trim() ?? before.cron;
    const timeZone = body.timeZone ?? before.timeZone;
    const enabled = body.enabled ?? before.enabled;
    const nextRunAt = planned(cronText, timeZone, enabled);
    const url = body.url === undefined ? undefined : await checkedLink(body.url);
    const deliverTo =
      body.deliverTo === undefined
        ? undefined
        : await deliveriesService.checkTargets(body.deliverTo);
    const changes = {
      ...(deliverTo !== undefined && { deliverTo }),
      ...(body.name !== undefined && { name: body.name }),
      ...(body.environment !== undefined && { environment: body.environment }),
      cron: cronText,
      timeZone,
      enabled,
      nextRunAt,
      ...(body.output !== undefined && { output: body.output }),
      ...(body.nameField !== undefined && { nameField: body.nameField }),
      ...(body.fileName !== undefined && { fileName: body.fileName }),
      ...(body.sheet !== undefined && { sheet: body.sheet }),
      ...(body.mapping !== undefined && { mapping: body.mapping }),
      ...(body.groupBy !== undefined && { groupBy: body.groupBy }),
      ...(body.records !== undefined && {
        source: 'records',
        records: encrypt(JSON.stringify(body.records)),
        url: null,
      }),
      ...(url !== undefined && { source: 'url', url, records: null }),
    };
    const [updated] = await transaction(async () => {
      const saved = await db
        .update(schedule)
        .set({ ...changes, updatedAt: new Date() })
        .where(eq(schedule.id, id))
        .returning();
      const { records: _r, nextRunAt: _n, ...shown } = changes as Record<string, unknown>;
      const { records: _b, ...was } = before as unknown as Record<string, unknown>;
      await audit({
        action: 'schedule.updated',
        target: { type: 'schedule', id },
        changes: {
          ...diff(was, shown, Object.keys(shown)),
          ...(body.records !== undefined && { records: { after: body.records.length } }),
        },
      });
      return saved;
    });
    return view(updated as Row);
  },

  async remove(id: string) {
    await row(id);
    await transaction(async () => {
      await db.delete(schedule).where(eq(schedule.id, id));
      await audit({ action: 'schedule.deleted', target: { type: 'schedule', id }, changes: {} });
    });
  },

  /** Runs a schedule now, whatever its next run; the next run stays as it was. */
  async runNow(workspaceId: string, id: string) {
    const found = await row(id);
    await run(workspaceId, found, new Date());
    return view(await row(id));
  },

  /** Starts every due schedule of every workspace. Each is claimed before it runs. */
  async runDue(now = new Date()): Promise<number> {
    const workspaces = await db.select({ id: organization.id }).from(organization);
    let started = 0;
    for (const { id: workspaceId } of workspaces) {
      await withTenant(workspaceId, async () => {
        const due = await transaction(() =>
          db
            .select()
            .from(schedule)
            .where(
              and(
                eq(schedule.enabled, true),
                isNotNull(schedule.nextRunAt),
                lte(schedule.nextRunAt, now),
              ),
            ),
        );
        for (const found of due) {
          let next: Date | null = null;
          try {
            next = nextRun(parseCron(found.cron), found.timeZone, now);
          } catch {
            next = null;
          }
          // Moving the next run is the claim: another worker's update finds nothing to change.
          const claimed = await transaction(() =>
            db
              .update(schedule)
              .set({ nextRunAt: next })
              .where(
                and(eq(schedule.id, found.id), eq(schedule.nextRunAt, found.nextRunAt as Date)),
              )
              .returning({ id: schedule.id }),
          );
          if (claimed.length === 0) continue;
          if (await run(workspaceId, found, now)) started += 1;
        }
      });
    }
    return started;
  },
};

export const scheduleCron = cron('run-schedules', '* * * * *', async function runSchedules() {
  await schedulesService.runDue();
});
