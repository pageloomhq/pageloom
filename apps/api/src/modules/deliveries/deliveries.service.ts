// Delivery (build item 5.3, adr/0169): a finished job's file sent on to email lists or an
// S3-compatible bucket. A job or schedule names its targets; when the job succeeds one `deliver` job
// per target is queued, retried on the store's or the network's failures, and recorded in
// `delivery`. Mail carries a download link, not the file (the mail contract has no attachments, and
// links keep messages small and out of spam folders), plus a one-click unsubscribe link per address.
import {
  type DeliveryConfig,
  delivery,
  deliveryTarget,
  generationJob,
  mailSuppression,
  organization,
  schedule,
  template,
} from '@pageloom/db';
import { checkUrl, SafeFetchError } from '@pageloom/net';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { job, Mail, provider, queue, type Static, storage, transaction, withTenant } from 'temenos';
import { decrypt, encrypt } from 'temenos/crypto';
import { audit } from '../../common/audit';
import { downloadToken, unsubscribeToken } from '../../common/delivery/links';
import { putObject, S3Error } from '../../common/delivery/s3';
import { limit } from '../../common/entitlements';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { emitWebhook } from '../webhooks/webhooks.service';
import {
  DeliveryError,
  type Delivery as DeliveryView,
  MOST_TARGETS,
  type NewTarget,
  type TargetChanges,
  type Target as TargetView,
} from './deliveries.schema';

type TargetRow = typeof deliveryTarget.$inferSelect;
type DeliveryRow = typeof delivery.$inferSelect;
type Failure = { code: string; message: string };

/** Bytes a file may have to be put in a bucket in one request. */
const MOST_UPLOAD_BYTES = 512 * 1024 * 1024;

const DEFAULT_SUBJECT = '{file} from {workspace}';

function view(row: TargetRow): Static<typeof TargetView> {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as 'email' | 's3',
    settings: row.config as unknown as Record<string, unknown>,
    enabled: row.enabled,
    lastError: row.lastError ?? null,
    lastUsedAt: row.lastUsedAt,
    createdAt: row.createdAt,
  };
}

function deliveryView(row: DeliveryRow): Static<typeof DeliveryView> {
  return {
    id: row.id,
    jobId: row.jobId,
    targetId: row.targetId,
    targetName: row.targetName,
    kind: row.kind,
    status: row.status as 'queued' | 'sent' | 'failed',
    attempts: row.attempts,
    detail: row.detail ?? null,
    error: row.error ?? null,
    sentAt: row.sentAt,
    createdAt: row.createdAt,
  };
}

/** Checks and normalises settings; S3 endpoints go through the SSRF checks now and at each use. */
async function settingsOf(
  settings:
    | Static<typeof NewTarget>['settings']
    | NonNullable<Static<typeof TargetChanges>['settings']>,
  before?: TargetRow,
): Promise<{ config: DeliveryConfig; secret: string | null }> {
  if (settings.kind === 'email') {
    const to = [...new Set(settings.to.map((a) => a.trim().toLowerCase()))];
    return {
      config: {
        kind: 'email',
        to,
        subject: settings.subject ?? DEFAULT_SUBJECT,
        message: settings.message ?? '',
        replyTo: settings.replyTo ?? null,
      },
      secret: null,
    };
  }
  let endpoint: URL;
  try {
    ({ url: endpoint } = await checkUrl(settings.endpoint, {
      allowPrivate: env.DELIVERY_ALLOW_PRIVATE,
    }));
  } catch (error) {
    if (error instanceof SafeFetchError) throw DeliveryError.TARGET_INVALID(error.message);
    throw error;
  }
  if (endpoint.pathname !== '/' || endpoint.search) {
    throw DeliveryError.TARGET_INVALID(
      'The endpoint is an origin only, such as https://s3.example.com.',
    );
  }
  const secret =
    settings.secretAccessKey !== undefined
      ? encrypt(settings.secretAccessKey)
      : before?.kind === 's3'
        ? before.secret
        : null;
  if (!secret) throw DeliveryError.TARGET_INVALID('Give the secret access key.');
  return {
    config: {
      kind: 's3',
      endpoint: endpoint.origin,
      region: settings.region,
      bucket: settings.bucket,
      prefix: settings.prefix ?? '',
      accessKeyId: settings.accessKeyId,
      pathStyle: settings.pathStyle ?? false,
    },
    secret,
  };
}

/** What an audit entry may say about settings: no addresses, no keys. */
function auditable(config: DeliveryConfig) {
  return config.kind === 'email'
    ? { kind: 'email', recipients: config.to.length }
    : { kind: 's3', endpoint: config.endpoint, bucket: config.bucket, prefix: config.prefix };
}

async function targetRow(id: string): Promise<TargetRow> {
  const [found] = await transaction(() =>
    db.select().from(deliveryTarget).where(eq(deliveryTarget.id, id)),
  );
  if (!found) throw DeliveryError.TARGET_NOT_FOUND();
  return found;
}

/** `{file}`, `{template}`, `{workspace}` and `{date}` in a subject, message or key prefix. */
function fill(text: string, words: Record<string, string>): string {
  let out = text;
  for (const [word, value] of Object.entries(words)) out = out.replaceAll(`{${word}}`, value);
  return out;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function size(bytes: number | null): string {
  if (bytes === null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface MailParts {
  workspace: string;
  subject: string;
  message: string;
  file: string;
  fileSize: number | null;
  link: string | null;
  expiresAt: Date | null;
  unsubscribe: string;
}

/** A plain-text and an HTML part with the same words (mail with both is less often filtered). */
export function composeMail(parts: MailParts): { text: string; html: string } {
  const until = parts.expiresAt?.toISOString().slice(0, 10);
  const lines = [
    ...(parts.message ? [parts.message, ''] : []),
    ...(parts.link
      ? [
          `Download ${parts.file}${parts.fileSize !== null ? ` (${size(parts.fileSize)})` : ''}: ${parts.link}`,
          ...(until ? [`The link works until ${until}.`] : []),
        ]
      : ['This is a test from Pageloom: delivery to this address works.']),
    '',
    '--',
    `Sent by ${parts.workspace} with Pageloom.`,
    `To stop these emails: ${parts.unsubscribe}`,
  ];
  const paragraphs = parts.message
    ? parts.message
        .split(/\n{2,}/)
        .map((p) => `<p>${escapeHtml(p).replaceAll('\n', '<br>')}</p>`)
        .join('')
    : '';
  const body = parts.link
    ? `<p><a href="${escapeHtml(parts.link)}">Download ${escapeHtml(parts.file)}</a>${
        parts.fileSize !== null ? ` (${size(parts.fileSize)})` : ''
      }</p>${until ? `<p>The link works until ${until}.</p>` : ''}`
    : '<p>This is a test from Pageloom: delivery to this address works.</p>';
  const html = `<!doctype html><html><body style="font-family:sans-serif">${paragraphs}${body}<hr><p style="color:#555;font-size:12px">Sent by ${escapeHtml(
    parts.workspace,
  )} with Pageloom. <a href="${escapeHtml(parts.unsubscribe)}">Stop these emails</a></p></body></html>`;
  return { text: lines.join('\n'), html };
}

async function workspaceName(workspaceId: string): Promise<string> {
  const [found] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, workspaceId));
  return found?.name ?? 'A workspace';
}

/** The sender shown: the workspace's name before the platform's address. */
function sender(workspace: string): string {
  const shown = workspace.replace(/["\\<>\r\n]/g, '').slice(0, 60);
  return `"${shown}" <${env.MAIL_FROM}>`;
}

/** Addresses of `to` that did not unsubscribe. */
async function reachable(to: string[]): Promise<string[]> {
  if (to.length === 0) return [];
  const stopped = await transaction(() =>
    db
      .select({ email: mailSuppression.email })
      .from(mailSuppression)
      .where(inArray(mailSuppression.email, to)),
  );
  const gone = new Set(stopped.map((s) => s.email));
  return to.filter((a) => !gone.has(a));
}

/** Delivery mail recipients in the last day. */
async function mailedToday(now: Date): Promise<number> {
  const [row] = await transaction(() =>
    db
      .select({
        n: sql<number>`coalesce(sum((${delivery.detail}->>'recipients')::int), 0)::int`,
      })
      .from(delivery)
      .where(
        and(
          eq(delivery.kind, 'email'),
          eq(delivery.status, 'sent'),
          gte(delivery.sentAt, new Date(now.getTime() - 86_400_000)),
        ),
      ),
  );
  return row?.n ?? 0;
}

interface Sending {
  workspaceId: string;
  target: TargetRow;
  file: { name: string; key: string | null; size: number | null; expiresAt: Date | null };
  jobId: string | null;
  templateName: string;
  idempotencyKey: string;
  now: Date;
}

class DeliveryFailure extends Error {
  constructor(
    readonly failure: Failure,
    readonly retryable: boolean,
  ) {
    super(failure.message);
  }
}

async function sendMail(s: Sending): Promise<Record<string, unknown>> {
  const config = s.target.config as Extract<DeliveryConfig, { kind: 'email' }>;
  const to = await reachable(config.to);
  if (to.length === 0) {
    throw new DeliveryFailure(
      { code: 'NO_RECIPIENTS', message: 'Every address of this target has unsubscribed.' },
      false,
    );
  }
  const most = await limit(s.workspaceId, 'mailPerDay');
  if (most !== null && (await mailedToday(s.now)) + to.length > most) {
    throw new DeliveryFailure(
      {
        code: 'MAIL_LIMIT',
        message: `This plan sends delivery mail to at most ${most} addresses a day.`,
      },
      false,
    );
  }
  const workspace = await workspaceName(s.workspaceId);
  const words = {
    file: s.file.name,
    template: s.templateName,
    workspace,
    date: s.now.toISOString().slice(0, 10),
  };
  const link =
    s.jobId && s.file.expiresAt
      ? `${env.BETTER_AUTH_URL}/v1/public/downloads/${await downloadToken(s.workspaceId, s.jobId, s.file.expiresAt)}`
      : null;
  const subject = fill(link ? config.subject : 'Test: {workspace} delivery', words).slice(0, 200);
  // One mail per address: each has its own unsubscribe link and nobody sees the others.
  for (const address of to) {
    const unsubscribe = `${env.STUDIO_URL}/unsubscribe/${await unsubscribeToken(s.workspaceId, address)}`;
    const { text, html } = composeMail({
      workspace,
      subject,
      message: fill(config.message, words),
      file: s.file.name,
      fileSize: s.file.size,
      link,
      expiresAt: s.file.expiresAt,
      unsubscribe,
    });
    try {
      // `provider(Mail)`: the `mail` facade takes no idempotency key, and a retry must not mail an
      // address twice (temenos gap, adr/0169).
      await provider(Mail).send({
        to: address,
        subject,
        text,
        html,
        from: sender(workspace),
        ...(config.replyTo && { replyTo: config.replyTo }),
        idempotencyKey: `${s.idempotencyKey}:${address}`,
      });
    } catch {
      // A provider's message may quote the address: only a generic reason is kept.
      throw new DeliveryFailure(
        { code: 'MAIL_FAILED', message: 'The mail provider did not accept the message.' },
        true,
      );
    }
  }
  return { recipients: to.length, skipped: config.to.length - to.length };
}

async function putFile(s: Sending): Promise<Record<string, unknown>> {
  const config = s.target.config as Extract<DeliveryConfig, { kind: 's3' }>;
  const words = {
    file: s.file.name,
    template: s.templateName,
    workspace: '',
    date: s.now.toISOString().slice(0, 10),
  };
  let body: Uint8Array;
  let name: string;
  let type: string;
  if (s.file.key) {
    const blob = await storage.get(s.file.key);
    if (!blob) {
      throw new DeliveryFailure(
        { code: 'FILE_GONE', message: "The job's file has been deleted." },
        false,
      );
    }
    if (blob.size > MOST_UPLOAD_BYTES) {
      throw new DeliveryFailure(
        { code: 'FILE_TOO_LARGE', message: 'Files over 512 MB cannot be put in a bucket yet.' },
        false,
      );
    }
    body = new Uint8Array(await blob.arrayBuffer());
    name = s.file.name;
    type = name.endsWith('.zip') ? 'application/zip' : 'application/pdf';
  } else {
    body = new TextEncoder().encode('Pageloom can put files here.\n');
    name = 'pageloom-test.txt';
    type = 'text/plain';
  }
  const key = `${fill(config.prefix, words).replace(/^\/+/, '')}${name}`;
  try {
    await putObject(
      {
        endpoint: config.endpoint,
        region: config.region,
        bucket: config.bucket,
        accessKeyId: config.accessKeyId,
        secretAccessKey: decrypt(s.target.secret as string),
        pathStyle: config.pathStyle,
      },
      key,
      body,
      { contentType: type, allowPrivate: env.DELIVERY_ALLOW_PRIVATE, now: s.now },
    );
  } catch (error) {
    if (error instanceof S3Error) {
      throw new DeliveryFailure({ code: error.code, message: error.message }, error.retryable);
    }
    throw error;
  }
  return { key, bytes: body.byteLength };
}

function send(s: Sending) {
  return s.target.kind === 'email' ? sendMail(s) : putFile(s);
}

async function targetFailed(targetId: string, failure: Failure | null, now: Date) {
  await transaction(() =>
    db
      .update(deliveryTarget)
      .set(failure ? { lastError: failure } : { lastError: null, lastUsedAt: now })
      .where(eq(deliveryTarget.id, targetId)),
  );
}

async function settle(
  row: DeliveryRow,
  outcome: { detail?: Record<string, unknown>; failure?: Failure },
) {
  const now = new Date();
  await transaction(async () => {
    const [changed] = await db
      .update(delivery)
      .set(
        outcome.failure
          ? { status: 'failed', error: outcome.failure }
          : { status: 'sent', detail: outcome.detail ?? null, sentAt: now, error: null },
      )
      .where(and(eq(delivery.id, row.id), eq(delivery.status, 'queued')))
      .returning({ id: delivery.id });
    if (!changed) return;
    await emitWebhook(outcome.failure ? 'delivery.failed' : 'delivery.sent', {
      deliveryId: row.id,
      jobId: row.jobId,
      targetId: row.targetId,
      kind: row.kind,
      ...(outcome.failure && { code: outcome.failure.code }),
    });
  });
  if (row.targetId) await targetFailed(row.targetId, outcome.failure ?? null, now);
}

/** One delivery: the job's file to one target. Retried when the store or the network fails. */
async function deliver({ workspaceId, deliveryId }: { workspaceId: string; deliveryId: string }) {
  await withTenant(workspaceId, async () => {
    const [found] = await transaction(() =>
      db
        .select({
          row: delivery,
          target: deliveryTarget,
          job: generationJob,
          templateName: template.name,
        })
        .from(delivery)
        .innerJoin(generationJob, eq(generationJob.id, delivery.jobId))
        .innerJoin(template, eq(template.id, generationJob.templateId))
        .leftJoin(deliveryTarget, eq(deliveryTarget.id, delivery.targetId))
        .where(eq(delivery.id, deliveryId)),
    );
    // Delivery is at least once: one already settled is left as it is.
    if (!found || found.row.status !== 'queued') return;
    const { row, target } = found;
    if (!target || !target.enabled) {
      await settle(row, {
        failure: { code: 'TARGET_GONE', message: 'The target was deleted or turned off.' },
      });
      return;
    }
    await transaction(() =>
      db
        .update(delivery)
        .set({ attempts: sql`${delivery.attempts} + 1` })
        .where(eq(delivery.id, row.id)),
    );
    try {
      const detail = await send({
        workspaceId,
        target,
        file: {
          name: found.job.fileName,
          key: found.job.fileKey,
          size: found.job.fileSize,
          expiresAt: found.job.expiresAt,
        },
        jobId: found.job.id,
        templateName: found.templateName,
        idempotencyKey: row.id,
        now: new Date(),
      });
      await settle(row, { detail });
    } catch (error) {
      if (error instanceof DeliveryFailure && !error.retryable) {
        await settle(row, { failure: error.failure });
        return;
      }
      // Tried again; the last try's failure is kept by `onFailure`.
      const failure =
        error instanceof DeliveryFailure
          ? error.failure
          : { code: 'DELIVERY_FAILED', message: 'The delivery failed.' };
      await transaction(() =>
        db.update(delivery).set({ error: failure }).where(eq(delivery.id, row.id)),
      );
      throw error;
    }
  });
}

/** `onFailure` of the deliver job: its last try failed. */
export function deliveryGaveUp({
  workspaceId,
  deliveryId,
}: {
  workspaceId: string;
  deliveryId: string;
}) {
  return withTenant(workspaceId, async () => {
    const [row] = await transaction(() =>
      db.select().from(delivery).where(eq(delivery.id, deliveryId)),
    );
    if (!row || row.status !== 'queued') return;
    await settle(row, {
      failure: row.error ?? { code: 'DELIVERY_FAILED', message: 'The delivery failed.' },
    });
  });
}

export const deliverJob = job('deliver', deliver, {
  retry: { attempts: 5, backoff: 'exponential', delay: 30 },
  onFailure: deliveryGaveUp,
});

export const deliveriesService = {
  async list() {
    const rows = await transaction(() =>
      db.select().from(deliveryTarget).orderBy(asc(deliveryTarget.createdAt)),
    );
    return rows.map(view);
  },

  async get(id: string) {
    return view(await targetRow(id));
  },

  async create(userId: string, body: Static<typeof NewTarget>) {
    const { config, secret } = await settingsOf(body.settings);
    const id = Bun.randomUUIDv7();
    const [created] = await transaction(async () => {
      const inserted = await db
        .insert(deliveryTarget)
        .values({
          id,
          name: body.name,
          kind: config.kind,
          config,
          secret,
          enabled: body.enabled ?? true,
          createdBy: userId,
        })
        .returning();
      await audit({
        action: 'delivery_target.created',
        target: { type: 'delivery_target', id },
        changes: { name: { after: body.name }, settings: { after: auditable(config) } },
      });
      return inserted;
    });
    return view(created as TargetRow);
  },

  async update(id: string, body: Static<typeof TargetChanges>) {
    const before = await targetRow(id);
    const next = body.settings ? await settingsOf(body.settings, before) : null;
    if (next && next.config.kind !== before.kind) {
      throw DeliveryError.TARGET_INVALID('A target keeps its kind; make a new one instead.');
    }
    const [updated] = await transaction(async () => {
      const changed = await db
        .update(deliveryTarget)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          ...(body.enabled !== undefined && { enabled: body.enabled }),
          ...(next && { config: next.config, secret: next.secret, lastError: null }),
        })
        .where(eq(deliveryTarget.id, id))
        .returning();
      await audit({
        action: 'delivery_target.updated',
        target: { type: 'delivery_target', id },
        changes: {
          ...(body.name !== undefined && { name: { before: before.name, after: body.name } }),
          ...(body.enabled !== undefined && {
            enabled: { before: before.enabled, after: body.enabled },
          }),
          ...(next && {
            settings: { before: auditable(before.config), after: auditable(next.config) },
          }),
        },
      });
      return changed;
    });
    return view(updated as TargetRow);
  },

  async remove(id: string) {
    const before = await targetRow(id);
    await transaction(async () => {
      await db.delete(deliveryTarget).where(eq(deliveryTarget.id, id));
      // Schedules stop naming it, so their next runs still start.
      await db
        .update(schedule)
        .set({ deliverTo: sql`array_remove(${schedule.deliverTo}, ${id})` })
        .where(sql`${id} = any(${schedule.deliverTo})`);
      await audit({
        action: 'delivery_target.deleted',
        target: { type: 'delivery_target', id },
        changes: { name: { before: before.name } },
      });
    });
  },

  /** Sends a test (a short mail, or `pageloom-test.txt`) and records the outcome on the target. */
  async test(workspaceId: string, id: string) {
    const target = await targetRow(id);
    const now = new Date();
    try {
      const detail = await send({
        workspaceId,
        target,
        file: { name: 'pageloom-test.txt', key: null, size: null, expiresAt: null },
        jobId: null,
        templateName: '',
        idempotencyKey: `test:${id}:${now.getTime()}`,
        now,
      });
      await targetFailed(id, null, now);
      return { ok: true, detail, error: null };
    } catch (error) {
      if (!(error instanceof DeliveryFailure)) throw error;
      await targetFailed(id, error.failure, now);
      return { ok: false, detail: null, error: error.failure };
    }
  },

  /** The ids a job or schedule may deliver to: existing targets, each once, at most five. */
  async checkTargets(ids: readonly string[] | undefined): Promise<string[]> {
    const unique = [...new Set(ids ?? [])];
    if (unique.length === 0) return [];
    if (unique.length > MOST_TARGETS) {
      throw DeliveryError.TARGET_INVALID(`At most ${MOST_TARGETS} delivery targets.`);
    }
    const found = await transaction(() =>
      db
        .select({ id: deliveryTarget.id })
        .from(deliveryTarget)
        .where(inArray(deliveryTarget.id, unique)),
    );
    if (found.length !== unique.length) throw DeliveryError.TARGET_NOT_FOUND();
    return unique;
  },

  /**
   * Records one delivery per target of a job that just succeeded; call inside the transaction that
   * marks it succeeded. Answers the delivery ids to queue once it has committed.
   */
  async record(jobId: string, targetIds: readonly string[]): Promise<string[]> {
    if (targetIds.length === 0) return [];
    const targets = await db
      .select()
      .from(deliveryTarget)
      .where(inArray(deliveryTarget.id, [...targetIds]));
    if (targets.length === 0) return [];
    const rows = await db
      .insert(delivery)
      .values(
        targets.map((target) => ({
          id: Bun.randomUUIDv7(),
          jobId,
          targetId: target.id,
          targetName: target.name,
          kind: target.kind,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: delivery.id });
    return rows.map((r) => r.id);
  },

  /** A job's deliveries not yet tried; call inside a transaction. */
  async waiting(jobId: string): Promise<string[]> {
    const rows = await db
      .select({ id: delivery.id })
      .from(delivery)
      .where(
        and(eq(delivery.jobId, jobId), eq(delivery.status, 'queued'), eq(delivery.attempts, 0)),
      );
    return rows.map((r) => r.id);
  },

  /** Queues recorded deliveries (each once: the job key is the delivery's id). */
  async queue(workspaceId: string, deliveryIds: readonly string[]) {
    for (const deliveryId of deliveryIds) {
      await queue.add(deliverJob, { workspaceId, deliveryId }, { key: deliveryId });
    }
  },

  async ofJob(jobId: string) {
    const rows = await transaction(() =>
      db.select().from(delivery).where(eq(delivery.jobId, jobId)).orderBy(desc(delivery.createdAt)),
    );
    return rows.map(deliveryView);
  },

  /** Where a download link leads: a fresh 15-minute link to the job's file. */
  async download(workspaceId: string, jobId: string): Promise<string> {
    return withTenant(workspaceId, async () => {
      const [found] = await transaction(() =>
        db
          .select({ key: generationJob.fileKey, expiresAt: generationJob.expiresAt })
          .from(generationJob)
          .where(and(eq(generationJob.id, jobId), eq(generationJob.status, 'succeeded'))),
      );
      if (!found?.key) throw DeliveryError.LINK_INVALID();
      if (found.expiresAt && found.expiresAt <= new Date()) throw DeliveryError.LINK_EXPIRED();
      return storage.signedUrl(found.key, { expiresIn: 15 * 60 });
    });
  },

  /** Stops a workspace's delivery mail to one address; safe to repeat. */
  async unsubscribe(workspaceId: string, email: string) {
    await withTenant(workspaceId, () =>
      transaction(() =>
        db.insert(mailSuppression).values({ email, reason: 'unsubscribed' }).onConflictDoNothing(),
      ),
    );
    return { workspace: await workspaceName(workspaceId), email };
  },

  workspaceName,
};
