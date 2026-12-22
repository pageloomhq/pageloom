import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import {
  FeedbackChange,
  FeedbackEntry,
  FeedbackError,
  FeedbackParams,
  FeedbackQuery,
  FeedbackSent,
  FeedbackWorkspaceParams,
  NewFeedback,
} from './feedback.schema';
import { feedbackService } from './feedback.service';

// The studio's Send feedback: any member, never an API key; left out of the public reference.
export const feedbackRoutes = routes('/v1/workspaces/:workspaceId/feedback', {
  tag: 'Feedback',
  errors: FeedbackError,
}).post(
  '/',
  ({ params, body, user, request }) =>
    feedbackService.send(
      params.workspaceId,
      user.id,
      body,
      request.headers.get('user-agent') ?? '',
    ),
  {
    params: FeedbackWorkspaceParams,
    body: NewFeedback,
    guard: workspaceAccess(undefined, { key: false }),
    response: FeedbackSent,
    detail: { hide: true },
  },
);

// Platform staff only (adr/0164).
const staff = { role: 'admin', detail: { hide: true } } as const;

export const feedbackAdminRoutes = routes('/v1/admin/feedback', {
  tag: 'Admin',
  errors: FeedbackError,
})
  .get('/', ({ query }) => feedbackService.list(query.status), {
    ...staff,
    query: FeedbackQuery,
    response: t.Array(FeedbackEntry),
  })
  .patch(
    '/:feedbackId',
    ({ params, body }) => feedbackService.setStatus(params.feedbackId, body.status),
    { ...staff, params: FeedbackParams, body: FeedbackChange, response: FeedbackEntry },
  );
