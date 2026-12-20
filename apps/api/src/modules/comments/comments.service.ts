// Comments on templates (build item 5.9a, adr/0183). Any member may comment, viewers too; API keys
// may not (comments are people talking). Threads hang on a block of the draft and, optionally, a
// range of its text. Only the author edits or deletes a comment; a thread is resolved or reopened by
// its author or by anyone who may write content. Deleted comments keep their row with the body
// emptied, so a thread's replies stay in place. The audit log records who did what, never the text.
import { templateComment, user } from '@pageloom/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { currentTenant, ForbiddenException, type Static, transaction } from 'temenos';
import { allows } from '../../auth/access';
import { audit } from '../../common/audit';
import { memberRole } from '../../common/guards/workspace-access';
import { db } from '../../database/db';
import { templatesService } from '../templates/templates.service';
import { type Comment, CommentError, type NewComment } from './comments.schema';

/** Comments one template may have, deleted ones included. */
export const MOST_COMMENTS = 2000;

type Row = typeof templateComment.$inferSelect;

function shape(row: Row, authorName: string | null): Static<typeof Comment> {
  return {
    id: row.id,
    templateId: row.templateId,
    threadId: row.threadId,
    blockId: row.blockId,
    start: row.start,
    end: row.end,
    quote: row.quote,
    body: row.deletedAt ? '' : row.body,
    authorId: row.authorId,
    authorName,
    resolvedAt: row.resolvedAt,
    resolvedBy: row.resolvedBy,
    editedAt: row.editedAt,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
  };
}

const columns = { row: templateComment, authorName: user.name };

async function find(commentId: string): Promise<Row> {
  const [row] = await db.select().from(templateComment).where(eq(templateComment.id, commentId));
  if (!row) throw CommentError.COMMENT_NOT_FOUND();
  return row;
}

async function nameOf(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId));
  return row?.name ?? null;
}

async function canWriteContent(userId: string): Promise<boolean> {
  const role = await memberRole(currentTenant() as string, userId);
  return role !== null && allows(role, { content: ['write'] });
}

export const commentsService = {
  async list(templateId: string): Promise<Static<typeof Comment>[]> {
    await templatesService.get(templateId);
    return transaction(async () =>
      (
        await db
          .select(columns)
          .from(templateComment)
          .leftJoin(user, eq(user.id, templateComment.authorId))
          .where(eq(templateComment.templateId, templateId))
          .orderBy(asc(templateComment.createdAt), asc(templateComment.id))
      ).map(({ row, authorName }) => shape(row, authorName)),
    );
  },

  async create(
    userId: string,
    templateId: string,
    body: Static<typeof NewComment>,
  ): Promise<Static<typeof Comment>> {
    // A template of another workspace is a 404 here, before the foreign key sees it.
    await templatesService.get(templateId);
    if ((body.start === undefined) !== (body.end === undefined)) {
      throw CommentError.COMMENT_INVALID('Give both start and end, or neither.');
    }
    if (body.start !== undefined && body.end !== undefined && body.end < body.start) {
      throw CommentError.COMMENT_INVALID('The range ends before it starts.');
    }
    if (body.start !== undefined && !body.blockId) {
      throw CommentError.COMMENT_INVALID('A range needs its block.');
    }
    return transaction(async () => {
      let anchor = {
        blockId: body.blockId ?? null,
        start: body.start ?? null,
        end: body.end ?? null,
        quote: body.quote ?? null,
      };
      if (body.threadId) {
        const [thread] = await db
          .select()
          .from(templateComment)
          .where(
            and(
              eq(templateComment.id, body.threadId),
              eq(templateComment.templateId, templateId),
              isNull(templateComment.threadId),
            ),
          );
        if (!thread) throw CommentError.COMMENT_INVALID('The thread is not on this template.');
        anchor = { blockId: thread.blockId, start: thread.start, end: thread.end, quote: null };
      }
      if (
        (await db.$count(templateComment, eq(templateComment.templateId, templateId))) >=
        MOST_COMMENTS
      ) {
        throw CommentError.TOO_MANY_COMMENTS();
      }
      const [row] = await db
        .insert(templateComment)
        .values({
          id: Bun.randomUUIDv7(),
          templateId,
          threadId: body.threadId ?? null,
          ...anchor,
          body: body.body,
          authorId: userId,
        })
        .returning();
      const made = row as Row;
      await audit({
        action: body.threadId ? 'comment.replied' : 'comment.created',
        target: { type: 'comment', id: made.id },
        changes: {
          templateId: { after: templateId },
          ...(made.threadId && { threadId: { after: made.threadId } }),
          ...(made.blockId && { blockId: { after: made.blockId } }),
        },
      });
      return shape(made, await nameOf(userId));
    });
  },

  edit(userId: string, commentId: string, text: string): Promise<Static<typeof Comment>> {
    return transaction(async () => {
      const old = await find(commentId);
      if (old.deletedAt) throw CommentError.COMMENT_NOT_FOUND();
      if (old.authorId !== userId) throw new ForbiddenException('Only its author edits a comment.');
      const [row] = await db
        .update(templateComment)
        .set({ body: text, editedAt: new Date() })
        .where(eq(templateComment.id, commentId))
        .returning();
      await audit({ action: 'comment.edited', target: { type: 'comment', id: commentId } });
      return shape(row as Row, await nameOf(old.authorId));
    });
  },

  remove(userId: string, commentId: string): Promise<Static<typeof Comment>> {
    return transaction(async () => {
      const old = await find(commentId);
      if (old.authorId !== userId) {
        throw new ForbiddenException('Only its author deletes a comment.');
      }
      if (old.deletedAt) return shape(old, await nameOf(old.authorId));
      const [row] = await db
        .update(templateComment)
        .set({ body: '', deletedAt: new Date() })
        .where(eq(templateComment.id, commentId))
        .returning();
      await audit({ action: 'comment.deleted', target: { type: 'comment', id: commentId } });
      return shape(row as Row, await nameOf(old.authorId));
    });
  },

  async resolve(
    userId: string,
    commentId: string,
    resolved: boolean,
  ): Promise<Static<typeof Comment>> {
    const writer = await canWriteContent(userId);
    return transaction(async () => {
      const old = await find(commentId);
      if (old.threadId) throw CommentError.COMMENT_INVALID('Resolve the thread, not a reply.');
      if (old.authorId !== userId && !writer) {
        throw new ForbiddenException('Only the thread’s author or an editor resolves it.');
      }
      if (Boolean(old.resolvedAt) === resolved) return shape(old, await nameOf(old.authorId));
      const [row] = await db
        .update(templateComment)
        .set(
          resolved
            ? { resolvedAt: new Date(), resolvedBy: userId }
            : { resolvedAt: null, resolvedBy: null },
        )
        .where(eq(templateComment.id, commentId))
        .returning();
      await audit({
        action: resolved ? 'comment.resolved' : 'comment.reopened',
        target: { type: 'comment', id: commentId },
      });
      return shape(row as Row, await nameOf(old.authorId));
    });
  },
};
