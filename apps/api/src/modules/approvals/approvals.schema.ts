import { errors, t } from 'temenos';

export const ApprovalRule = t.Object({
  /** Approvals a publish needs; 0 means none. */
  required: t.Integer(),
  /** User IDs; empty means anyone who may write content. */
  approvers: t.Array(t.String()),
});

export const NewApprovalRule = t.Object({
  required: t.Integer({ minimum: 0, maximum: 5 }),
  approvers: t.Array(t.String({ minLength: 1, maxLength: 100 }), { maxItems: 20 }),
});

export const Review = t.Object({
  reviewerId: t.Union([t.String(), t.Null()]),
  reviewerName: t.Union([t.String(), t.Null()]),
  decision: t.Union([t.Literal('approve'), t.Literal('reject')]),
  comment: t.String(),
  createdAt: t.Date(),
});

export const PublishRequest = t.Object({
  id: t.String(),
  templateId: t.String(),
  /** The draft revision it asks to publish. */
  revision: t.Integer(),
  note: t.String(),
  status: t.Union([
    t.Literal('open'),
    t.Literal('approved'),
    t.Literal('rejected'),
    t.Literal('withdrawn'),
    t.Literal('published'),
  ]),
  requestedBy: t.Union([t.String(), t.Null()]),
  requesterName: t.Union([t.String(), t.Null()]),
  /** The version it was published as. */
  version: t.Union([t.Integer(), t.Null()]),
  createdAt: t.Date(),
  closedAt: t.Union([t.Date(), t.Null()]),
  /** The draft was saved since: it can no longer be reviewed or published. */
  stale: t.Boolean(),
  /** Approvals the rule asks for now. */
  required: t.Integer(),
  reviews: t.Array(Review),
});

export const NewPublishRequest = t.Object({ note: t.Optional(t.String({ maxLength: 500 })) });

export const NewReview = t.Object({
  decision: t.Union([t.Literal('approve'), t.Literal('reject')]),
  comment: t.Optional(t.String({ maxLength: 1000 })),
});

export const ApprovalTemplateParams = t.Object({ workspaceId: t.String(), templateId: t.String() });
export const RequestParams = t.Object({ workspaceId: t.String(), requestId: t.String() });

export const ApprovalError = errors({
  REQUEST_NOT_FOUND: [404, 'Publish request not found'],
  APPROVALS_OFF: [400, 'This template does not need approval; publish it directly.'],
  APPROVER_NOT_MEMBER: [400, 'Every approver must be a member of the workspace.'],
  APPROVER_CANNOT_EDIT: [400, 'Every approver must be a member whose role edits templates.'],
  REQUEST_EXISTS: [409, 'The draft as it is already has a request.'],
  REQUEST_CLOSED: [409, 'This request is no longer open.'],
  REQUEST_STALE: [409, 'The draft changed since this request; ask for review again.'],
  ALREADY_REVIEWED: [409, 'You have already answered this request.'],
});
