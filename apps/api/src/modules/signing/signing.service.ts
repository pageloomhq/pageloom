// E-signature requests (adr/0222). A version filled with data is sent to people to sign, one after
// another or all at once. Each signer gets a link (stored as its SHA-256 only, made when they are
// asked), sees the document, and signs by typing their name or drawing; the signature goes into the
// data at their signature blocks (adr/0221) and the version is rendered again. The request is
// charged once, when it is made, for the pages of the document; showing it to signers and making the
// signed file are free. The signed file ends with a signing record page.
import { build, type JsonValue } from '@pageloom/core';
import { organization, signingRequest, signingSigner } from '@pageloom/db';
import { renderVersion } from '@pageloom/worker/render';
import { withTestMark } from '@pageloom/worker/test-mark';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  currentTenant,
  HttpException,
  Mail,
  provider,
  type Static,
  transaction,
  withTenant,
} from 'temenos';
import { isTest, pinned } from '../../common/api-key';
import { audit } from '../../common/audit';
import { refused } from '../../common/metrics';
import { suspensionOf } from '../../common/suspension';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { creditsService } from '../credits/credits.service';
import { GenerateError } from '../generate/generate.schema';
import { dataErrors, generateSource, ready, safeFileName } from '../generate/generate.service';
import { templatesService } from '../templates/templates.service';
import {
  type NewSigningAnswer,
  type NewSigningRequest,
  type SignBody,
  SigningError,
  type SigningPage,
  type SigningRequest,
} from './signing.schema';

const PREFIX = 'ps_';
const DAY = 86_400_000;
const DEFAULT_DAYS = 30;

type RequestRow = typeof signingRequest.$inferSelect;
type SignerRow = typeof signingSigner.$inferSelect;
type Status = Static<typeof SigningRequest>['status'];
type SignerStatus = Static<typeof SigningRequest>['signers'][number]['status'];

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');
const newToken = () =>
  PREFIX + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The data paths of the version's signature blocks, wherever they stand. */
export function signatureFields(template: unknown): Set<string> {
  const found = new Set<string>();
  const walk = (node: unknown, depth: number) => {
    if (depth > 200 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    const record = node as Record<string, unknown>;
    if (record.t === 'signature' && typeof record.field === 'string') found.add(record.field);
    for (const value of Object.values(record)) walk(value, depth + 1);
  };
  walk(template, 0);
  return found;
}

function statusOf(row: RequestRow, now = Date.now()): Status {
  if (row.status === 'pending' && row.expiresAt.getTime() <= now) return 'expired';
  return row.status as Status;
}

function signerStatus(row: SignerRow): SignerStatus {
  if (row.signedAt) return 'signed';
  if (row.declinedAt) return 'declined';
  return row.invitedAt ? 'asked' : 'waiting';
}

function shape(row: RequestRow, signers: SignerRow[]): Static<typeof SigningRequest> {
  return {
    id: row.id,
    templateId: row.templateId,
    version: row.version,
    name: row.name,
    mode: row.mode as 'live' | 'test',
    order: row.order as 'sequential' | 'parallel',
    status: statusOf(row),
    pages: row.pages,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    completedAt: row.completedAt,
    signers: signers
      .sort((a, b) => a.position - b.position)
      .map((s) => ({
        id: s.id,
        position: s.position,
        name: s.name,
        email: s.email,
        fields: s.fields,
        status: signerStatus(s),
        invitedAt: s.invitedAt,
        viewedAt: s.viewedAt,
        signedAt: s.signedAt,
        declinedAt: s.declinedAt,
      })),
  };
}

/** `2026-12-21 10:00 UTC`: what a signature's caption and the record page say. */
const stamp = (date: Date) => `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** The request's data with the signatures given so far at their signers' fields. */
function signedData(request: RequestRow, signers: SignerRow[]): JsonValue {
  const data = structuredClone(request.data ?? {}) as Record<string, JsonValue>;
  for (const signer of signers) {
    if (!signer.signedAt || !signer.signature) continue;
    for (const path of signer.fields) {
      const value = {
        signedBy: signer.name,
        signedAt: stamp(signer.signedAt),
        ...signer.signature,
      } as JsonValue;
      // A dotted path makes the objects on its way.
      const parts = path.split('.');
      let at: Record<string, JsonValue> = data;
      for (const part of parts.slice(0, -1)) {
        const next = at[part];
        if (next === null || typeof next !== 'object' || Array.isArray(next)) at[part] = {};
        at = at[part] as Record<string, JsonValue>;
      }
      at[parts.at(-1) as string] = value;
    }
  }
  return data;
}

/** The signing record page: who signed what, when and how. */
function recordTemplate(request: RequestRow, signers: SignerRow[]) {
  const line = (text: string) => build.paragraph([build.text(text)]);
  const rows = signers
    .sort((a, b) => a.position - b.position)
    .map((s) => {
      const how = s.signature?.strokes ? 'drawn' : 'typed';
      const when = s.signedAt ? `signed ${stamp(s.signedAt)} (${how})` : 'not signed';
      return line(`${s.position + 1}. ${s.name} <${s.email}>: ${when}`);
    });
  return build.template(
    [
      build.section([
        build.heading(1, [build.text('Signing record')]),
        line(`Document: ${request.name}`),
        line(`Request: ${request.id}, template version ${request.version}`),
        line(`Sent: ${stamp(request.createdAt)}`),
        ...(request.completedAt ? [line(`Completed: ${stamp(request.completedAt)}`)] : []),
        line(
          'Each signer opened a personal link sent to their email address and agreed to sign electronically.',
        ),
        ...rows,
      ]),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
}

async function renderBytes(
  template: unknown,
  data: JsonValue,
  options: {
    profile: string;
    now: Date;
    test: boolean;
    title: string;
    after?: Uint8Array[];
  },
): Promise<{ bytes: Uint8Array; pages: number }> {
  const invalid = dataErrors(template, data);
  if (invalid.length > 0) {
    refused.inc({ code: 'DATA_INVALID' });
    throw GenerateError.DATA_INVALID(undefined, { details: { errors: invalid } });
  }
  const prepared = await ready(template, data);
  const chunks: Uint8Array[] = [];
  let pages = 0;
  try {
    await renderVersion((chunk) => void chunks.push(chunk), {
      template: options.test ? withTestMark(prepared.template) : prepared.template,
      data: prepared.data as JsonValue,
      profile: options.profile,
      now: options.now,
      maxPages: env.GENERATE_MAX_PAGES,
      images: prepared.images,
      fonts: prepared.fonts,
      pdfs: prepared.pdfs,
      output: { title: options.title, ...(options.after && { after: options.after }) },
      onLaidOut: (document) => {
        pages = document.pages.length;
      },
    });
  } catch (error) {
    if (error instanceof HttpException) throw error;
    const message = error instanceof Error ? error.message : 'The document could not be made.';
    throw GenerateError.RENDER_FAILED(message);
  }
  return { bytes: Bun.concatArrayBuffers(chunks, Infinity, true), pages };
}

/** The document as it stands: signatures so far; once completed, with the signing record. */
async function documentOf(request: RequestRow, signers: SignerRow[]) {
  const version = await templatesService.resolve(request.templateId, { version: request.version });
  const done = request.status === 'completed';
  const now = request.completedAt ?? request.createdAt;
  const after = done
    ? [
        (
          await renderBytes(
            recordTemplate(request, signers),
            {},
            {
              profile: version.profile,
              now,
              test: false,
              title: 'Signing record',
            },
          )
        ).bytes,
      ]
    : undefined;
  const made = await renderBytes(version.template, signedData(request, signers), {
    profile: version.profile,
    now,
    test: request.mode === 'test',
    title: request.name,
    ...(after && { after }),
  });
  return new Response(made.bytes, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="${safeFileName(request.name)}"`,
      'x-pageloom-pages': String(made.pages),
    },
  });
}

async function workspaceName(workspaceId: string): Promise<string> {
  const [row] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, workspaceId));
  return row?.name ?? 'Pageloom';
}

/** Mails a signer their link; mail is mocked until the product is complete. */
async function mailSigner(
  kind: 'ask' | 'done',
  workspace: string,
  request: RequestRow,
  signer: SignerRow,
  token: string,
): Promise<void> {
  const link = `${env.STUDIO_URL.replace(/\/$/, '')}/s/${token}`;
  const subject =
    kind === 'ask'
      ? `${workspace} asks you to sign: ${request.name}`
      : `Signed by everyone: ${request.name}`;
  const lead =
    kind === 'ask'
      ? `${workspace} asks you to sign "${request.name}".`
      : `Everyone has signed "${request.name}". The signed document is at the same link.`;
  const text = `Hello ${signer.name},\n\n${lead}\n\n${link}\n\nThe link is personal: do not forward it.`;
  const html = `<!doctype html><html><body><p>Hello ${escapeHtml(signer.name)},</p><p>${escapeHtml(
    lead,
  )}</p><p><a href="${escapeHtml(link)}">Open the document</a></p><p>The link is personal: do not forward it.</p></body></html>`;
  const shown = workspace.replace(/["\\<>\r\n]/g, '').slice(0, 60);
  try {
    await provider(Mail).send({
      to: signer.email,
      subject,
      text,
      html,
      from: `"${shown}" <${env.MAIL_FROM}>`,
      idempotencyKey: `signing:${signer.id}:${kind}`,
    });
  } catch (error) {
    // The signer can still be given the link another way; the address is never logged.
    console.error('signing: mail not accepted', error instanceof Error ? error.name : 'error');
  }
}

/** Gives the signers asked now a token each; answers their links. */
async function ask(rows: SignerRow[], now: Date) {
  const links: { signer: SignerRow; token: string }[] = [];
  for (const row of rows) {
    const token = newToken();
    const [updated] = await db
      .update(signingSigner)
      .set({ hash: sha256(token), invitedAt: now })
      .where(eq(signingSigner.id, row.id))
      .returning();
    links.push({ signer: updated as SignerRow, token });
  }
  return links;
}

/** The signer of a token, found before its workspace is known (the `signing_signer_lookup` policy). */
async function signerOf(token: string): Promise<SignerRow> {
  if (!token.startsWith(PREFIX)) throw SigningError.SIGNING_NOT_FOUND();
  const hash = sha256(token);
  const row = await transaction(async () => {
    await db.execute(sql`select set_config('app.signing_hash', ${hash}, true)`);
    const [found] = await db.select().from(signingSigner).where(eq(signingSigner.hash, hash));
    return found;
  });
  if (!row) throw SigningError.SIGNING_NOT_FOUND();
  if (await suspensionOf(row.tenantId)) throw SigningError.SIGNING_NOT_FOUND();
  return row;
}

async function loaded(requestId: string) {
  const [request] = await db.select().from(signingRequest).where(eq(signingRequest.id, requestId));
  if (!request) throw SigningError.SIGNING_NOT_FOUND();
  const signers = await db
    .select()
    .from(signingSigner)
    .where(eq(signingSigner.requestId, requestId))
    .orderBy(asc(signingSigner.position));
  return { request, signers };
}

export const signingService = {
  /**
   * Makes a request: the data is checked and the document rendered (refused data and documents
   * that cannot be made are never charged), the pages are charged once, and the first signer (in
   * turn) or every signer (all at once) is asked.
   */
  async create(
    userId: string | null,
    templateId: string,
    body: Static<typeof NewSigningRequest>,
    options: { idempotencyKey?: string | undefined } = {},
  ): Promise<Static<typeof NewSigningAnswer>> {
    const workspaceId = currentTenant() as string;
    const pin = pinned({
      ...(body.environment !== undefined && { environment: body.environment }),
      ...(body.version !== undefined && { version: body.version }),
    });
    const version = await templatesService.resolve(
      templateId,
      pin.version === undefined ? { environment: pin.environment ?? 'production' } : pin,
    );
    // Each signer signs some of the version's signature blocks, and no block has two signers.
    const fields = signatureFields(version.template);
    const taken = new Set<string>();
    for (const [i, signer] of body.signers.entries()) {
      for (const field of signer.fields) {
        if (!fields.has(field)) {
          throw SigningError.SIGNERS_INVALID(
            `signers[${i}].fields: no signature block "${field}".`,
          );
        }
        if (taken.has(field)) {
          throw SigningError.SIGNERS_INVALID(
            `signers[${i}].fields: "${field}" has another signer.`,
          );
        }
        taken.add(field);
      }
    }
    const test = isTest();
    const now = new Date();
    const data = (body.data ?? {}) as JsonValue;
    const made = await renderBytes(version.template, data, {
      profile: version.profile,
      now,
      test,
      title: body.name,
    });
    const { source, keyPrefix } = generateSource(options.idempotencyKey, {
      route: 'signing',
      templateId,
      version: version.number,
      body,
    });
    const about = { templateId, version: version.number };
    if (!test) await creditsService.hold({ source, pages: made.pages, ...about }, { keyPrefix });
    await creditsService.record({ source, pages: made.pages, ...about, test }, { debit: false });
    const order = body.order ?? 'sequential';
    const id = Bun.randomUUIDv7();
    const { request, links } = await transaction(async () => {
      const [request] = await db
        .insert(signingRequest)
        .values({
          id,
          templateId,
          version: version.number,
          name: body.name,
          data,
          mode: test ? 'test' : 'live',
          order,
          pages: made.pages,
          createdBy: userId,
          createdAt: now,
          expiresAt: new Date(now.getTime() + (body.expiresInDays ?? DEFAULT_DAYS) * DAY),
        })
        .returning();
      const signers = await db
        .insert(signingSigner)
        .values(
          body.signers.map((s, position) => ({
            id: Bun.randomUUIDv7(),
            requestId: id,
            position,
            name: s.name,
            email: s.email,
            fields: s.fields,
          })),
        )
        .returning();
      const first = signers.sort((a, b) => a.position - b.position);
      const links = await ask(order === 'parallel' ? first : first.slice(0, 1), now);
      await audit({
        action: 'signing.created',
        target: { type: 'signing_request', id },
        changes: {
          templateId: { after: templateId },
          version: { after: version.number },
          name: { after: body.name },
          signers: { after: body.signers.length },
          order: { after: order },
        },
      });
      return { request: request as RequestRow, links };
    });
    if (body.notify !== false) {
      const workspace = await workspaceName(workspaceId);
      for (const { signer, token } of links) {
        await mailSigner('ask', workspace, request, signer, token);
      }
    }
    const { signers } = await transaction(() => loaded(id));
    return {
      ...shape(request, signers),
      links: links.map(({ signer, token }) => ({
        signerId: signer.id,
        token,
        path: `/s/${token}`,
      })),
    };
  },

  list(): Promise<Static<typeof SigningRequest>[]> {
    return transaction(async () => {
      const requests = await db
        .select()
        .from(signingRequest)
        .orderBy(desc(signingRequest.createdAt))
        .limit(200);
      if (requests.length === 0) return [];
      const signers = await db
        .select()
        .from(signingSigner)
        .where(
          inArray(
            signingSigner.requestId,
            requests.map((r) => r.id),
          ),
        );
      return requests.map((r) =>
        shape(
          r,
          signers.filter((s) => s.requestId === r.id),
        ),
      );
    });
  },

  get(requestId: string): Promise<Static<typeof SigningRequest>> {
    return transaction(async () => {
      const { request, signers } = await loaded(requestId);
      return shape(request, signers);
    });
  },

  /** The document as it stands, or signed with its record once everyone has signed. Free. */
  async pdf(requestId: string): Promise<Response> {
    const { request, signers } = await transaction(() => loaded(requestId));
    return documentOf(request, signers);
  },

  /** Closes a pending request: the signers' links stop. */
  cancel(requestId: string): Promise<Static<typeof SigningRequest>> {
    return transaction(async () => {
      const { request, signers } = await loaded(requestId);
      if (statusOf(request) !== 'pending') throw SigningError.SIGNING_CLOSED();
      const [row] = await db
        .update(signingRequest)
        .set({ status: 'canceled', closedAt: new Date() })
        .where(eq(signingRequest.id, requestId))
        .returning();
      await audit({
        action: 'signing.canceled',
        target: { type: 'signing_request', id: requestId },
      });
      return shape(row as RequestRow, signers);
    });
  },

  /** A signer's page: the request's name, their fields and everyone's progress; never the data. */
  async page(token: string): Promise<Static<typeof SigningPage>> {
    const found = await signerOf(token);
    return withTenant(found.tenantId, () =>
      transaction(async () => {
        const { request, signers } = await loaded(found.requestId);
        const signer = signers.find((s) => s.id === found.id) as SignerRow;
        if (!signer.viewedAt) {
          await db
            .update(signingSigner)
            .set({ viewedAt: new Date() })
            .where(eq(signingSigner.id, signer.id));
        }
        return {
          name: request.name,
          signer: { name: signer.name, fields: signer.fields, status: signerStatus(signer) },
          status: statusOf(request),
          order: request.order as 'sequential' | 'parallel',
          signers: signers.map((s) => ({ name: s.name, status: signerStatus(s) })),
          test: request.mode === 'test',
          expiresAt: request.expiresAt,
        };
      }),
    );
  },

  /** The document for a signer: as it stands, or signed once everyone has signed. */
  async signerPdf(token: string): Promise<Response> {
    const found = await signerOf(token);
    return withTenant(found.tenantId, async () => {
      const { request, signers } = await transaction(() => loaded(found.requestId));
      const status = statusOf(request);
      if (status !== 'pending' && status !== 'completed') throw SigningError.SIGNING_NOT_FOUND();
      return documentOf(request, signers);
    });
  },

  /**
   * Signs: the signature is kept for the signer's fields. In turn, the next signer is asked; once
   * everyone has signed, the request is completed and every signer is told.
   */
  async sign(token: string, body: Static<typeof SignBody>): Promise<Static<typeof SigningPage>> {
    if ((body.typed === undefined) === (body.strokes === undefined)) {
      throw SigningError.SIGNATURE_INVALID();
    }
    for (const stroke of body.strokes ?? []) {
      if (stroke.length % 2 !== 0) throw SigningError.SIGNATURE_INVALID('Strokes are x, y pairs.');
    }
    const points = (body.strokes ?? []).reduce((n, s) => n + s.length / 2, 0);
    if (points > 5000) throw SigningError.SIGNATURE_INVALID('At most 5000 points.');
    const found = await signerOf(token);
    const now = new Date();
    const outcome = await withTenant(found.tenantId, () =>
      transaction(async () => {
        // One signature at a time per request.
        await db.execute(
          sql`select 1 from signing_request where id = ${found.requestId} for update`,
        );
        const { request, signers } = await loaded(found.requestId);
        const signer = signers.find((s) => s.id === found.id) as SignerRow;
        if (statusOf(request) !== 'pending' || signerStatus(signer) !== 'asked') {
          throw SigningError.SIGNING_CLOSED();
        }
        const signature =
          body.typed !== undefined ? { typed: body.typed } : { strokes: body.strokes };
        await db
          .update(signingSigner)
          .set({ signedAt: now, signature: signature as SignerRow['signature'] })
          .where(eq(signingSigner.id, signer.id));
        signer.signedAt = now;
        signer.signature = signature as SignerRow['signature'];
        await audit({
          action: 'signing.signed',
          target: { type: 'signing_request', id: request.id },
          changes: {
            signer: { after: signer.position },
            method: { after: body.typed ? 'typed' : 'drawn' },
          },
          actor: { id: null, type: 'system' },
        });
        const left = signers.filter((s) => !s.signedAt);
        let asked: { signer: SignerRow; token: string }[] = [];
        let done = request;
        if (left.length === 0) {
          const [row] = await db
            .update(signingRequest)
            .set({ status: 'completed', completedAt: now, closedAt: now })
            .where(eq(signingRequest.id, request.id))
            .returning();
          done = row as RequestRow;
          await audit({
            action: 'signing.completed',
            target: { type: 'signing_request', id: request.id },
            actor: { id: null, type: 'system' },
          });
        } else if (request.order === 'sequential') {
          asked = await ask(left.slice(0, 1), now);
        }
        return { request: done, signers, asked };
      }),
    );
    const workspace = await withTenant(found.tenantId, () => workspaceName(found.tenantId));
    for (const { signer, token: next } of outcome.asked) {
      await mailSigner('ask', workspace, outcome.request, signer, next);
    }
    // Everyone is told at their own link, which now shows the signed document. Their tokens are not
    // kept, so this mail carries the signer's link only for the one who signed last.
    if (outcome.request.status === 'completed') {
      const last = outcome.signers.find((s) => s.id === found.id) as SignerRow;
      await mailSigner('done', workspace, outcome.request, last, token);
    }
    return signingService.page(token);
  },

  /** Declines: the request closes for everyone. */
  async decline(token: string, reason: string | undefined): Promise<Static<typeof SigningPage>> {
    const found = await signerOf(token);
    await withTenant(found.tenantId, () =>
      transaction(async () => {
        await db.execute(
          sql`select 1 from signing_request where id = ${found.requestId} for update`,
        );
        const { request, signers } = await loaded(found.requestId);
        const signer = signers.find((s) => s.id === found.id) as SignerRow;
        if (statusOf(request) !== 'pending' || signerStatus(signer) !== 'asked') {
          throw SigningError.SIGNING_CLOSED();
        }
        const now = new Date();
        await db
          .update(signingSigner)
          .set({ declinedAt: now, declineReason: reason ?? null })
          .where(eq(signingSigner.id, signer.id));
        await db
          .update(signingRequest)
          .set({ status: 'declined', closedAt: now })
          .where(and(eq(signingRequest.id, request.id)));
        await audit({
          action: 'signing.declined',
          target: { type: 'signing_request', id: request.id },
          changes: { signer: { after: signer.position } },
          actor: { id: null, type: 'system' },
        });
      }),
    );
    return signingService.page(token);
  },
};
