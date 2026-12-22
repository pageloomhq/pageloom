import { errors, t } from 'temenos';

export const FeedbackKind = t.Union([t.Literal('problem'), t.Literal('idea'), t.Literal('other')]);
export const FeedbackStatus = t.Union([t.Literal('open'), t.Literal('done')]);

export const NewFeedback = t.Object({
  kind: FeedbackKind,
  message: t.String({ minLength: 1, maxLength: 4000, pattern: '\\S' }),
  /** The screen's route pattern, such as `/w/$workspaceId/templates`. */
  route: t.String({ maxLength: 200 }),
  release: t.String({ maxLength: 100 }),
});

export const FeedbackSent = t.Object({ id: t.String() });
export const FeedbackWorkspaceParams = t.Object({ workspaceId: t.String() });

/** Feedback as staff read it, with who to answer. */
export const FeedbackEntry = t.Object({
  id: t.String(),
  kind: FeedbackKind,
  message: t.String(),
  route: t.String(),
  release: t.String(),
  browser: t.String(),
  status: FeedbackStatus,
  createdAt: t.Date(),
  workspaceId: t.String(),
  workspaceName: t.String(),
  userName: t.Union([t.String(), t.Null()]),
  userEmail: t.Union([t.String(), t.Null()]),
});

export const FeedbackQuery = t.Object({ status: t.Optional(FeedbackStatus) });
export const FeedbackParams = t.Object({ feedbackId: t.String({ maxLength: 100 }) });
export const FeedbackChange = t.Object({ status: FeedbackStatus });

export const FeedbackError = errors({
  FEEDBACK_NOT_FOUND: [404, 'Feedback not found'],
  TOO_MUCH_FEEDBACK: [429, 'That is a lot of feedback for one day. Please send more tomorrow.'],
});
