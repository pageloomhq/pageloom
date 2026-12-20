import { errors, t } from 'temenos';

export const Comment = t.Object({
  id: t.String(),
  templateId: t.String(),
  /** The thread's first comment; null when this comment starts the thread. */
  threadId: t.Union([t.String(), t.Null()]),
  /** What the thread is about: a block of the draft and a range of its text (UTF-16 offsets). */
  blockId: t.Union([t.String(), t.Null()]),
  start: t.Union([t.Integer(), t.Null()]),
  end: t.Union([t.Integer(), t.Null()]),
  /** The text the range held when the thread started. */
  quote: t.Union([t.String(), t.Null()]),
  /** Empty once deleted. */
  body: t.String(),
  authorId: t.Union([t.String(), t.Null()]),
  authorName: t.Union([t.String(), t.Null()]),
  resolvedAt: t.Union([t.Date(), t.Null()]),
  resolvedBy: t.Union([t.String(), t.Null()]),
  editedAt: t.Union([t.Date(), t.Null()]),
  deletedAt: t.Union([t.Date(), t.Null()]),
  createdAt: t.Date(),
});

export const NewComment = t.Object({
  body: t.String({ minLength: 1, maxLength: 4000 }),
  /** A reply: the thread's first comment. Replies take the thread's anchor. */
  threadId: t.Optional(t.String({ maxLength: 100 })),
  blockId: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  start: t.Optional(t.Integer({ minimum: 0, maximum: 1_000_000 })),
  end: t.Optional(t.Integer({ minimum: 0, maximum: 1_000_000 })),
  quote: t.Optional(t.String({ maxLength: 500 })),
});

export const EditComment = t.Object({ body: t.String({ minLength: 1, maxLength: 4000 }) });
export const ResolveComment = t.Object({ resolved: t.Boolean() });

export const CommentTemplateParams = t.Object({ workspaceId: t.String(), templateId: t.String() });
export const CommentParams = t.Object({ workspaceId: t.String(), commentId: t.String() });

export const CommentError = errors({
  COMMENT_NOT_FOUND: [404, 'Comment not found'],
  COMMENT_INVALID: [400, 'The comment is not valid.'],
  TOO_MANY_COMMENTS: [409, 'This template has as many comments as it may have.'],
});
