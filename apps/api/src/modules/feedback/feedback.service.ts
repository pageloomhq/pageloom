// Feedback from the studio (adr/0235): a member writes it, platform staff read it and mark it done.
import { feedback, organization, user } from '@pageloom/db';
import { desc, eq } from 'drizzle-orm';
import { cache, currentUser, type Static } from 'temenos';
import { db } from '../../database/db';
import { type FeedbackEntry, FeedbackError, type NewFeedback } from './feedback.schema';

/** What one person may send in a UTC day. */
const MOST_PER_DAY = 30;
const MOST_LISTED = 200;

type Entry = Static<typeof FeedbackEntry>;

const entries = () =>
  db
    .select({
      id: feedback.id,
      kind: feedback.kind,
      message: feedback.message,
      route: feedback.route,
      release: feedback.release,
      browser: feedback.browser,
      status: feedback.status,
      createdAt: feedback.createdAt,
      workspaceId: feedback.workspaceId,
      workspaceName: organization.name,
      userName: user.name,
      userEmail: user.email,
    })
    .from(feedback)
    .innerJoin(organization, eq(organization.id, feedback.workspaceId))
    .leftJoin(user, eq(user.id, feedback.userId));

export const feedbackService = {
  async send(
    workspaceId: string,
    userId: string,
    input: Static<typeof NewFeedback>,
    browser: string,
  ): Promise<{ id: string }> {
    const day = new Date().toISOString().slice(0, 10);
    const sent = await cache.increment(`feedback:${userId}:${day}`, { ttl: 86_400 });
    if (sent > MOST_PER_DAY) throw FeedbackError.TOO_MUCH_FEEDBACK();
    const id = Bun.randomUUIDv7();
    await db.insert(feedback).values({
      id,
      workspaceId,
      userId,
      ...input,
      message: input.message.trim(),
      browser: browser.slice(0, 300),
    });
    return { id };
  },

  /** Newest first. */
  async list(status?: Entry['status']): Promise<Entry[]> {
    const rows = await entries()
      .where(status ? eq(feedback.status, status) : undefined)
      .orderBy(desc(feedback.createdAt), desc(feedback.id))
      .limit(MOST_LISTED);
    return rows as Entry[];
  },

  async setStatus(feedbackId: string, status: Entry['status']): Promise<Entry> {
    const done = status === 'done';
    await db
      .update(feedback)
      .set({
        status,
        handledBy: done ? (currentUser()?.id ?? null) : null,
        handledAt: done ? new Date() : null,
      })
      .where(eq(feedback.id, feedbackId));
    const [row] = await entries().where(eq(feedback.id, feedbackId));
    if (!row) throw FeedbackError.FEEDBACK_NOT_FOUND();
    return row as Entry;
  },
};
