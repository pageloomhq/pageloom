// Beta invites (adr/0234): staff invite addresses, each gets a mail with a personal link, and with
// `SIGN_UP=invite` an account is only made with that link and that address.
import { betaInvite, user } from '@pageloom/db';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { currentUser, Mail, provider, type Static } from 'temenos';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { type BetaInvite, InviteError, type InvitesMade, type SentInvite } from './invites.schema';

type Row = typeof betaInvite.$inferSelect;

/** Who may sign up, as `SIGN_UP` says; the tests change it. */
export const signUpRule: { mode: 'open' | 'invite' } = { mode: env.SIGN_UP };

const PREFIX = 'pb_';
const DAYS_OPEN = 14;
/** The admin page shows the newest; a private beta has fewer than this. */
const MOST_LISTED = 500;

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');
const newToken = () =>
  PREFIX + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const normal = (email: string) => email.trim().toLowerCase();
const expiry = (now: Date) => new Date(now.getTime() + DAYS_OPEN * 86_400_000);

export function inviteStatus(
  row: Pick<Row, 'acceptedAt' | 'revokedAt' | 'expiresAt'>,
  now = new Date(),
): 'pending' | 'accepted' | 'expired' | 'revoked' {
  if (row.acceptedAt) return 'accepted';
  if (row.revokedAt) return 'revoked';
  return row.expiresAt <= now ? 'expired' : 'pending';
}

const shown = (row: Row): Static<typeof BetaInvite> => ({
  id: row.id,
  email: row.email,
  note: row.note,
  status: inviteStatus(row),
  createdAt: row.createdAt,
  sentAt: row.sentAt,
  expiresAt: row.expiresAt,
  acceptedAt: row.acceptedAt,
});

/** Mails the link (mail is mocked until the product is complete); answers whether it was taken. */
async function send(row: Row, token: string): Promise<Static<typeof SentInvite>> {
  const link = `${env.STUDIO_URL.replace(/\/$/, '')}/sign-up?invite=${token}`;
  const lead = 'You are invited to the Pageloom private beta.';
  const rest = `The link is personal: it works for ${row.email} only, until ${row.expiresAt.toISOString().slice(0, 10)}.`;
  const escaped = Bun.escapeHTML(rest);
  let mailed = true;
  try {
    await provider(Mail).send({
      to: row.email,
      subject: 'Your invitation to the Pageloom beta',
      text: `Hello,\n\n${lead} Create your account here:\n\n${link}\n\n${rest}`,
      html: `<!doctype html><html><body><p>Hello,</p><p>${lead}</p><p><a href="${Bun.escapeHTML(link)}">Create your account</a></p><p>${escaped}</p></body></html>`,
      from: `"Pageloom" <${env.MAIL_FROM}>`,
      idempotencyKey: `beta-invite:${row.hash}`,
    });
  } catch (error) {
    // Staff can still pass the link on; the address is never logged.
    console.error('invites: mail not accepted', error instanceof Error ? error.name : 'error');
    mailed = false;
  }
  return { invite: shown(row), link, mailed };
}

/** The invite a token opens, while it is open. */
async function openInvite(token: string): Promise<Row | null> {
  if (!token.startsWith(PREFIX)) return null;
  const [row] = await db
    .select()
    .from(betaInvite)
    .where(
      and(
        eq(betaInvite.hash, sha256(token)),
        isNull(betaInvite.acceptedAt),
        isNull(betaInvite.revokedAt),
        gt(betaInvite.expiresAt, new Date()),
      ),
    );
  return row ?? null;
}

export const invitesService = {
  async list(): Promise<Static<typeof BetaInvite>[]> {
    const rows = await db
      .select()
      .from(betaInvite)
      .orderBy(desc(betaInvite.createdAt), desc(betaInvite.id))
      .limit(MOST_LISTED);
    return rows.map(shown);
  },

  /** Invites addresses; an expired or revoked invite is opened again with a new link. */
  async create(emails: string[], note = ''): Promise<Static<typeof InvitesMade>> {
    const wanted = [...new Set(emails.map(normal))];
    const accounts = new Set(
      (await db.select({ email: user.email }).from(user).where(inArray(user.email, wanted))).map(
        (row) => row.email,
      ),
    );
    const known = new Map(
      (await db.select().from(betaInvite).where(inArray(betaInvite.email, wanted))).map((row) => [
        row.email,
        row,
      ]),
    );
    const made: Static<typeof InvitesMade> = { sent: [], skipped: [] };
    for (const email of wanted) {
      const before = known.get(email);
      if (accounts.has(email)) {
        made.skipped.push({ email, reason: 'has_account' });
        continue;
      }
      if (before && inviteStatus(before) === 'pending') {
        made.skipped.push({ email, reason: 'already_invited' });
        continue;
      }
      const token = newToken();
      const now = new Date();
      const fresh = {
        hash: sha256(token),
        note,
        invitedBy: currentUser()?.id ?? null,
        createdAt: now,
        sentAt: now,
        expiresAt: expiry(now),
        revokedAt: null,
        acceptedAt: null,
        acceptedBy: null,
      };
      const [row] = await db
        .insert(betaInvite)
        .values({ id: Bun.randomUUIDv7(), email, ...fresh })
        .onConflictDoUpdate({ target: betaInvite.email, set: fresh })
        .returning();
      made.sent.push(await send(row as Row, token));
    }
    return made;
  },

  /** A new link for the same address; the old one stops working. */
  async resend(inviteId: string): Promise<Static<typeof SentInvite>> {
    const token = newToken();
    const now = new Date();
    const [row] = await db
      .update(betaInvite)
      .set({ hash: sha256(token), sentAt: now, expiresAt: expiry(now), revokedAt: null })
      .where(and(eq(betaInvite.id, inviteId), isNull(betaInvite.acceptedAt)))
      .returning();
    if (!row) throw await this.closed(inviteId);
    return send(row, token);
  },

  async revoke(inviteId: string): Promise<Static<typeof BetaInvite>> {
    const [row] = await db
      .update(betaInvite)
      .set({ revokedAt: new Date() })
      .where(and(eq(betaInvite.id, inviteId), isNull(betaInvite.acceptedAt)))
      .returning();
    if (!row) throw await this.closed(inviteId);
    return shown(row);
  },

  /** Why an invite could not be changed: used already, or never made. */
  async closed(inviteId: string) {
    const [row] = await db
      .select({ id: betaInvite.id })
      .from(betaInvite)
      .where(eq(betaInvite.id, inviteId));
    return row ? InviteError.INVITE_ACCEPTED() : InviteError.INVITE_NOT_FOUND();
  },

  /** What the sign-up page shows for a link. */
  async open(token: string) {
    const row = await openInvite(token);
    if (!row) throw InviteError.INVITE_NOT_FOUND();
    return { email: row.email, expiresAt: row.expiresAt };
  },

  /** Whether `token` lets `email` create an account. */
  async allows(token: string | null, email: string): Promise<boolean> {
    return token !== null && (await openInvite(token))?.email === normal(email);
  },

  /** Marks the address's invite used, once its account exists. */
  async accept(account: { id: string; email: string }): Promise<void> {
    await db
      .update(betaInvite)
      .set({ acceptedAt: new Date(), acceptedBy: account.id })
      .where(and(eq(betaInvite.email, normal(account.email)), isNull(betaInvite.acceptedAt)));
  },
};
