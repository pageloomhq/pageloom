import { t } from 'temenos';
import type { PLANS } from '../../common/entitlements';
import { Credits, UsageEntry } from '../credits/credits.schema';
import { Job } from '../jobs/jobs.schema';
import { Endpoint } from '../webhooks/webhooks.schema';

export const PlanSchema = t.Union([
  t.Literal('free'),
  t.Literal('starter'),
  t.Literal('pro'),
  t.Literal('business'),
  t.Literal('enterprise'),
]) satisfies { static: (typeof PLANS)[number] };

export const AdminSearch = t.Object({ q: t.String({ minLength: 1, maxLength: 200 }) });

export const WorkspaceHit = t.Object({
  id: t.String(),
  name: t.String(),
  slug: t.String(),
  createdAt: t.Date(),
  members: t.Integer(),
});

export const UserHit = t.Object({
  id: t.String(),
  name: t.String(),
  email: t.String(),
  /** Platform role: `member` or `admin`. */
  role: t.String(),
  banned: t.Boolean(),
  banReason: t.Union([t.String(), t.Null()]),
  twoFactorEnabled: t.Boolean(),
  createdAt: t.Date(),
  workspaces: t.Array(t.Object({ id: t.String(), name: t.String(), role: t.String() })),
});

export const AdminMember = t.Object({
  userId: t.String(),
  name: t.String(),
  email: t.String(),
  role: t.String(),
  twoFactorEnabled: t.Boolean(),
  banned: t.Boolean(),
  joinedAt: t.Date(),
});

/** A job as support sees it: never its file link. */
export const AdminJob = t.Omit(Job, ['url']);

/** What support needs about a workspace; never template contents, data, files or secrets. */
export const AdminWorkspace = t.Object({
  id: t.String(),
  name: t.String(),
  slug: t.String(),
  createdAt: t.Date(),
  plan: PlanSchema,
  requireTwoFactor: t.Boolean(),
  credits: Credits,
  members: t.Array(AdminMember),
  templates: t.Integer(),
  usage: t.Array(UsageEntry),
  jobs: t.Array(AdminJob),
  webhooks: t.Array(Endpoint),
});

export const AdminWorkspaceParams = t.Object({ workspaceId: t.String({ maxLength: 100 }) });
export const AdminJobParams = t.Object({
  workspaceId: t.String({ maxLength: 100 }),
  jobId: t.String({ maxLength: 100 }),
});
export const PlanChange = t.Object({ plan: PlanSchema });
