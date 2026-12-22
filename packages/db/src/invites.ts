// Beta invites (adr/0234). A platform table, not workspace-owned: staff invite an address before its
// person has an account or a workspace. The app role reaches it only through the invites module.
import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const betaInvite = pgTable(
  'beta_invite',
  {
    id: text('id').primaryKey(),
    /** Lower case; one invite per address, sent again rather than made twice. */
    email: text('email').notNull().unique(),
    /** SHA-256 of the link's token; the token itself is only in the mail and the answer. */
    hash: text('hash').notNull().unique(),
    /** Staff's own words, such as where the person came from; never shown to them. */
    note: text('note').notNull().default(''),
    invitedBy: text('invited_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
    sentAt: time('sent_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
    revokedAt: time('revoked_at'),
    acceptedAt: time('accepted_at'),
    acceptedBy: text('accepted_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (t) => [index('beta_invite_created_at_idx').on(t.createdAt)],
);
