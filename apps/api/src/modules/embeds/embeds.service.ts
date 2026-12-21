// Embed sessions (build item 5.13b, adr/0194): a short-lived `pl_embed_` token that opens one
// template in the studio editor inside a partner's iframe. The token is a key (auth/api-keys.ts)
// with the scopes `read` and `templates` that `workspaceAccess()` keeps to that template.
import { embedSession } from '@pageloom/db';
import { generateApiKey } from '@temenosjs/api-keys';
import { eq } from 'drizzle-orm';
import { NotFoundException, type Static, transaction } from 'temenos';
import { keyOf } from '../../common/api-key';
import { audit } from '../../common/audit';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { templatesService } from '../templates/templates.service';
import {
  type CreatedEmbedSession,
  EmbedError,
  type EmbedSession,
  type EmbedTheme,
  type NewEmbedSession,
} from './embeds.schema';

type Row = typeof embedSession.$inferSelect;

const DEFAULT_TTL = 900;

const shape = (row: Row): Static<typeof EmbedSession> => ({
  id: row.id,
  templateId: row.templateId,
  origin: row.origin,
  theme: row.theme as Static<typeof EmbedTheme>,
  expiresAt: row.expiresAt,
  revokedAt: row.revokedAt,
  createdAt: row.createdAt,
});

/** `https://host[:port]` as the browser writes an origin, or null. Plain http only for localhost. */
export function originOf(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== '/' || text.replace(/\/$/, '') !== url.origin) return null;
  return url.origin;
}

export const embedsService = {
  async create(
    userId: string,
    workspaceId: string,
    body: Static<typeof NewEmbedSession>,
  ): Promise<Static<typeof CreatedEmbedSession>> {
    const origin = originOf(body.origin);
    if (!origin) throw EmbedError.EMBED_ORIGIN_INVALID();
    // A template of another workspace is a 404 here, before the foreign key sees it.
    await templatesService.get(body.templateId);
    const { key: token, hash } = generateApiKey('pl_embed');
    const expiresAt = new Date(Date.now() + (body.ttlSeconds ?? DEFAULT_TTL) * 1000);
    return transaction(async () => {
      const [row] = await db
        .insert(embedSession)
        .values({
          id: Bun.randomUUIDv7(),
          templateId: body.templateId,
          hash,
          origin,
          theme: body.theme ?? {},
          createdBy: userId,
          apiKeyId: keyOf()?.id ?? null,
          expiresAt,
        })
        .returning();
      const session = shape(row as Row);
      await audit({
        action: 'embed_session.created',
        target: { type: 'embed_session', id: session.id },
        changes: {
          templateId: { after: session.templateId },
          origin: { after: origin },
          expiresAt: { after: session.expiresAt },
        },
      });
      const page = `${env.STUDIO_URL}/embed/${encodeURIComponent(workspaceId)}/${encodeURIComponent(body.templateId)}`;
      return { ...session, token, url: `${page}#token=${token}` };
    });
  },

  /** The session of the embed token this request carries: the iframe reads its origin and theme. */
  current(): Promise<Static<typeof EmbedSession>> {
    const embed = keyOf()?.data?.embed;
    if (!embed) throw EmbedError.EMBED_SESSION_NOT_FOUND();
    return transaction(async () => {
      const [row] = await db
        .select()
        .from(embedSession)
        .where(eq(embedSession.id, embed.sessionId));
      if (!row) throw EmbedError.EMBED_SESSION_NOT_FOUND();
      return shape(row);
    });
  },

  /** Ends the session now: its token stops working on the next request. */
  revoke(sessionId: string): Promise<Static<typeof EmbedSession>> {
    return transaction(async () => {
      const [old] = await db.select().from(embedSession).where(eq(embedSession.id, sessionId));
      if (!old) throw new NotFoundException('Embed session not found');
      if (old.revokedAt) return shape(old);
      const [row] = await db
        .update(embedSession)
        .set({ revokedAt: new Date() })
        .where(eq(embedSession.id, sessionId))
        .returning();
      await audit({
        action: 'embed_session.revoked',
        target: { type: 'embed_session', id: sessionId },
      });
      return shape(row as Row);
    });
  },
};
