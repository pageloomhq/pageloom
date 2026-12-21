// Public form links (build item 4.12d, adr/0163). A link lets anyone fill one template's form and get
// its PDF: live links are charged to the workspace, test links are free and watermarked. Only the
// token's SHA-256 is stored; the token is shown once. The public side learns the template's name and
// data schema, never the template, its sample data, the workspace or its balance.
import { abuseReport, publicLink } from '@pageloom/db';
import { and, desc, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import {
  cache,
  currentTenant,
  ForbiddenException,
  HttpException,
  logger,
  NotFoundException,
  type Static,
  transaction,
  withTenant,
} from 'temenos';
import { allows } from '../../auth/access';
import { audit } from '../../common/audit';
import { memberRole } from '../../common/guards/workspace-access';
import { refused } from '../../common/metrics';
import { suspensionOf } from '../../common/suspension';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { GenerateError } from '../generate/generate.schema';
import { dataErrors, generateService, ready } from '../generate/generate.service';
import { templatesService } from '../templates/templates.service';
import {
  type NewPublicLink,
  type PublicForm,
  type PublicLink,
  PublicLinkError,
  type PublicLinkWithToken,
} from './public-links.schema';

/** Active links one workspace may have. */
export const MOST_LINKS = 100;
const PREFIX = 'pf_';

type Row = typeof publicLink.$inferSelect;

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');

/** A new token: `pf_` and 32 random bytes in base64url. */
export function newToken(): string {
  return PREFIX + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}

function statusOf(row: Row): Static<typeof PublicLink>['status'] {
  if (row.revokedAt) return 'revoked';
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return 'expired';
  if (row.maxUses !== null && row.uses >= row.maxUses) return 'used';
  return 'active';
}

function shape(row: Row): Static<typeof PublicLink> {
  return {
    id: row.id,
    templateId: row.templateId,
    name: row.name,
    environment: row.environment as Static<typeof PublicLink>['environment'],
    mode: row.mode as Static<typeof PublicLink>['mode'],
    preview: `${row.hint}…`,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    maxUses: row.maxUses,
    uses: row.uses,
    revokedAt: row.revokedAt,
    status: statusOf(row),
  };
}

/** Rows that can still make a PDF. */
const usable = () =>
  and(
    isNull(publicLink.revokedAt),
    or(isNull(publicLink.expiresAt), gt(publicLink.expiresAt, new Date())),
    or(isNull(publicLink.maxUses), lt(publicLink.uses, publicLink.maxUses)),
  );

/**
 * The link of a token, found before its workspace is known: the transaction sets
 * `app.public_link_hash`, which the `public_link_lookup` policy lets see that one row. Unknown,
 * expired, used-up and revoked links are all the same 404.
 */
async function linkOf(token: string): Promise<Row> {
  if (!token.startsWith(PREFIX)) throw PublicLinkError.FORM_NOT_FOUND();
  const hash = sha256(token);
  const row = await transaction(async () => {
    await db.execute(sql`select set_config('app.public_link_hash', ${hash}, true)`);
    const [found] = await db.select().from(publicLink).where(eq(publicLink.hash, hash));
    return found;
  });
  if (!row || statusOf(row) !== 'active') throw PublicLinkError.FORM_NOT_FOUND();
  // A suspended workspace's forms are gone for the public (adr/0189).
  if (await suspensionOf(row.tenantId)) throw PublicLinkError.FORM_NOT_FOUND();
  return row;
}

/** The version the link serves now; nothing deployed is the same 404 as no link. */
async function versionOf(row: Row) {
  try {
    return await templatesService.resolve(row.templateId, {
      environment: row.environment as 'production' | 'staging',
    });
  } catch (error) {
    if (error instanceof HttpException && error.status === 404) {
      throw PublicLinkError.FORM_NOT_FOUND();
    }
    throw error;
  }
}

/** Reasons the public may give; `details` is free text. */
export const REPORT_REASONS = ['spam', 'phishing', 'illegal', 'other'] as const;

export const publicLinksService = {
  /**
   * A report from anyone with the link (adr/0189): kept for platform staff, never shown to the
   * workspace's members. Unknown and closed links are the same 404.
   */
  async report(
    token: string,
    body: { reason: (typeof REPORT_REASONS)[number]; details?: string | undefined },
  ): Promise<{ received: true }> {
    const row = await linkOf(token);
    await db.insert(abuseReport).values({
      id: Bun.randomUUIDv7(),
      workspaceId: row.tenantId,
      linkId: row.id,
      reason: body.reason,
      details: body.details ?? '',
    });
    return { received: true };
  },

  async create(
    userId: string,
    templateId: string,
    body: Static<typeof NewPublicLink>,
  ): Promise<Static<typeof PublicLinkWithToken>> {
    const workspaceId = currentTenant() as string;
    if (body.mode === 'live') {
      // A live link spends the workspace's credits without a key: owners and admins only.
      const role = await memberRole(workspaceId, userId);
      if (!role || !allows(role, { workspace: ['update'] })) {
        throw new ForbiddenException('Only owners and admins make live links; make a test link.');
      }
    }
    if (body.expiresAt && body.expiresAt.getTime() <= Date.now()) {
      throw PublicLinkError.LINK_INVALID('The expiry is in the past.');
    }
    // A template of another workspace is a 404 here, before the foreign key sees it.
    await templatesService.get(templateId);
    return transaction(async () => {
      if ((await db.$count(publicLink, usable())) >= MOST_LINKS) {
        throw PublicLinkError.TOO_MANY_LINKS();
      }
      const token = newToken();
      const [row] = await db
        .insert(publicLink)
        .values({
          id: Bun.randomUUIDv7(),
          templateId,
          name: body.name,
          environment: body.environment ?? 'production',
          mode: body.mode,
          hash: sha256(token),
          hint: token.slice(0, PREFIX.length + 4),
          createdBy: userId,
          expiresAt: body.expiresAt ?? null,
          maxUses: body.maxUses ?? null,
        })
        .returning();
      const link = shape(row as Row);
      await audit({
        action: 'public_link.created',
        target: { type: 'public_link', id: link.id },
        changes: {
          templateId: { after: templateId },
          name: { after: link.name },
          mode: { after: link.mode },
          environment: { after: link.environment },
          expiresAt: { after: link.expiresAt },
          maxUses: { after: link.maxUses },
        },
      });
      return { ...link, token, path: `/f/${token}` };
    });
  },

  list(templateId: string): Promise<Static<typeof PublicLink>[]> {
    return transaction(async () =>
      (
        await db
          .select()
          .from(publicLink)
          .where(eq(publicLink.templateId, templateId))
          .orderBy(desc(publicLink.createdAt))
      ).map(shape),
    );
  },

  /** Turned off at once; the row stays for the audit log. */
  revoke(linkId: string): Promise<Static<typeof PublicLink>> {
    return transaction(async () => {
      const [old] = await db.select().from(publicLink).where(eq(publicLink.id, linkId));
      if (!old) throw new NotFoundException('Form link not found');
      if (old.revokedAt) return shape(old);
      const [row] = await db
        .update(publicLink)
        .set({ revokedAt: new Date() })
        .where(eq(publicLink.id, linkId))
        .returning();
      await audit({ action: 'public_link.revoked', target: { type: 'public_link', id: linkId } });
      return shape(row as Row);
    });
  },

  /** The public form: the template's name and the served version's data schema. */
  async form(token: string): Promise<Static<typeof PublicForm>> {
    const row = await linkOf(token);
    return withTenant(row.tenantId, async () => {
      const [version, template] = await Promise.all([
        versionOf(row),
        templatesService.get(row.templateId),
      ]);
      const schema = (version.template as { dataSchema?: Record<string, unknown> }).dataSchema;
      return { name: template.name, dataSchema: schema ?? null, test: row.mode === 'test' };
    });
  },

  /**
   * One PDF through a link: the data is checked first (refused data is never rendered, billed or
   * counted), a use is taken, and the PDF streams through the generate path, charged to the workspace
   * for a live link. A PDF that cannot be rendered gives its use back.
   */
  async pdf(token: string, data: unknown): Promise<Response> {
    const row = await linkOf(token);
    return withTenant(row.tenantId, async () => {
      const version = await versionOf(row);
      const invalid = dataErrors(version.template, data ?? null);
      if (invalid.length > 0) {
        refused.inc({ code: 'DATA_INVALID' });
        throw GenerateError.DATA_INVALID(undefined, { details: { errors: invalid } });
      }
      const [template, prepared] = await Promise.all([
        templatesService.get(row.templateId),
        ready(version.template, data ?? null),
      ]);
      await withinDailyCaps(row.tenantId, row.id);
      const taken = await transaction(() =>
        db
          .update(publicLink)
          .set({ uses: sql`${publicLink.uses} + 1` })
          .where(and(eq(publicLink.id, row.id), usable()))
          .returning({ id: publicLink.id }),
      );
      if (taken.length === 0) throw PublicLinkError.FORM_NOT_FOUND();
      try {
        return await generateService.stream({
          workspaceId: row.tenantId,
          prepared,
          profile: version.profile,
          test: row.mode === 'test',
          fileName: template.name,
          templateId: row.templateId,
          version: version.number,
          idempotencyKey: undefined,
          request: { route: 'public-form', linkId: row.id },
          source: 'form',
        });
      } catch (error) {
        await transaction(() =>
          db
            .update(publicLink)
            .set({ uses: sql`greatest(${publicLink.uses} - 1, 0)` })
            .where(eq(publicLink.id, row.id)),
        );
        // The public never learns the workspace's balance.
        if (error instanceof HttpException && error.code === 'CREDITS_EXHAUSTED') {
          throw PublicLinkError.FORM_UNAVAILABLE();
        }
        throw error;
      }
    });
  },
};

/**
 * Counts one form PDF against the link's and the workspace's caps for the UTC day (shared cache,
 * so across instances). Over either: 429 FORM_BUSY, before anything is rendered or charged. A cache
 * that is down counts nothing; the per-address limit on the route still holds.
 */
async function withinDailyCaps(workspaceId: string, linkId: string): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const ttl = 86_400 + 3_600;
  try {
    const link = await cache.increment(`form-pdfs:link:${linkId}:${day}`, { ttl });
    const workspace = await cache.increment(`form-pdfs:ws:${workspaceId}:${day}`, { ttl });
    if (
      link > env.PUBLIC_FORM_PDFS_PER_LINK_PER_DAY ||
      workspace > env.PUBLIC_FORM_PDFS_PER_WORKSPACE_PER_DAY
    ) {
      refused.inc({ code: 'FORM_BUSY' });
      throw PublicLinkError.FORM_BUSY();
    }
  } catch (error) {
    if (error instanceof HttpException) throw error;
    logger.warn('form PDF caps not counted', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
