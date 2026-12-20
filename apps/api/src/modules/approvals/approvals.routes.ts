import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { TemplateError } from '../templates/templates.schema';
import {
  ApprovalError,
  ApprovalRule,
  ApprovalTemplateParams,
  NewApprovalRule,
  NewPublishRequest,
  NewReview,
  PublishRequest,
  RequestParams,
} from './approvals.schema';
import { approvalsService } from './approvals.service';

// Rules: owners and admins. Requests: content writers. Reviews: approvers (checked in the
// service). Only people: no API key asks for, gives or changes approval (adr/0185).
const people = workspaceAccess(undefined, { key: false });

export const approvalsRoutes = routes('/v1/workspaces/:workspaceId', {
  tag: 'Approvals',
  errors: { ...ApprovalError, ...TemplateError },
})
  .get(
    '/templates/:templateId/approvals',
    ({ params }) => approvalsService.rule(params.templateId),
    {
      params: ApprovalTemplateParams,
      guard: workspaceAccess(),
      response: ApprovalRule,
      detail: { description: 'How many approvals publishing the template needs, and from whom.' },
    },
  )
  .put(
    '/templates/:templateId/approvals',
    ({ params, body, user }) => approvalsService.setRule(user.id, params.templateId, body),
    {
      params: ApprovalTemplateParams,
      body: NewApprovalRule,
      guard: workspaceAccess({ workspace: ['update'] }),
      response: ApprovalRule,
      detail: {
        description:
          'Sets the approvals publishing needs (0 turns them off) and the approvers (empty: anyone who may write content). Owners and admins.',
      },
    },
  )
  .get(
    '/templates/:templateId/publish-requests',
    ({ params }) => approvalsService.list(params.templateId),
    { params: ApprovalTemplateParams, guard: people, response: t.Array(PublishRequest) },
  )
  .post(
    '/templates/:templateId/publish-requests',
    ({ params, body, user }) =>
      approvalsService.request(user.id, params.templateId, body.note ?? ''),
    {
      params: ApprovalTemplateParams,
      body: NewPublishRequest,
      guard: workspaceAccess({ content: ['write'] }),
      response: PublishRequest,
      detail: { description: 'Asks for review of the draft as it is now.' },
    },
  )
  .post(
    '/publish-requests/:requestId/reviews',
    ({ params, body, user, set }) => {
      set.status = 200;
      return approvalsService.review(user.id, params.requestId, body);
    },
    {
      params: RequestParams,
      body: NewReview,
      guard: people,
      response: PublishRequest,
      detail: {
        description:
          'Approves or rejects a request; approvers only, never the person who asked. Enough approvals make it approved.',
      },
    },
  )
  .delete(
    '/publish-requests/:requestId',
    ({ params, user }) => approvalsService.withdraw(user.id, params.requestId),
    { params: RequestParams, guard: people, response: PublishRequest },
  );
