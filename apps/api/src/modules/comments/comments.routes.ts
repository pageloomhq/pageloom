import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { TemplateError } from '../templates/templates.schema';
import {
  Comment,
  CommentError,
  CommentParams,
  CommentTemplateParams,
  EditComment,
  NewComment,
  ResolveComment,
} from './comments.schema';
import { commentsService } from './comments.service';

// Any member, viewers too; never an API key (adr/0183). Author and editor rules are in the service.
const people = workspaceAccess(undefined, { key: false });

export const commentsRoutes = routes('/v1/workspaces/:workspaceId', {
  tag: 'Comments',
  errors: { ...CommentError, ...TemplateError },
})
  .get('/templates/:templateId/comments', ({ params }) => commentsService.list(params.templateId), {
    params: CommentTemplateParams,
    guard: people,
    response: t.Array(Comment),
    detail: {
      description: "The template's comments, oldest first, resolved and deleted ones too.",
    },
  })
  .post(
    '/templates/:templateId/comments',
    ({ params, body, user }) => commentsService.create(user.id, params.templateId, body),
    {
      params: CommentTemplateParams,
      body: NewComment,
      guard: people,
      response: Comment,
      detail: {
        description:
          'Starts a thread on the template, a block or a range of its text, or replies to one (`threadId`).',
      },
    },
  )
  .patch(
    '/comments/:commentId',
    ({ params, body, user }) => commentsService.edit(user.id, params.commentId, body.body),
    {
      params: CommentParams,
      body: EditComment,
      guard: people,
      response: Comment,
      detail: { description: 'Changes the text; its author only.' },
    },
  )
  .delete(
    '/comments/:commentId',
    ({ params, user }) => commentsService.remove(user.id, params.commentId),
    {
      params: CommentParams,
      guard: people,
      response: Comment,
      detail: { description: 'Empties the comment; its author only. Replies stay.' },
    },
  )
  .post(
    '/comments/:commentId/resolve',
    ({ params, body, user, set }) => {
      set.status = 200;
      return commentsService.resolve(user.id, params.commentId, body.resolved);
    },
    {
      params: CommentParams,
      body: ResolveComment,
      guard: people,
      response: Comment,
      detail: {
        description:
          "Marks a thread done (`resolved: true`) or open again; the thread's author or anyone who may write content.",
      },
    },
  );
