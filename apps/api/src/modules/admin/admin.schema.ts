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
  /** Set when staff suspended the workspace (adr/0189). */
  suspension: t.Union([t.Object({ reason: t.String(), suspendedAt: t.Date() }), t.Null()]),
});

export const AbuseReport = t.Object({
  id: t.String(),
  workspaceId: t.String(),
  workspaceName: t.String(),
  linkId: t.String(),
  reason: t.String(),
  details: t.String(),
  status: t.Union([t.Literal('open'), t.Literal('dismissed'), t.Literal('actioned')]),
  note: t.String(),
  decidedAt: t.Union([t.Date(), t.Null()]),
  createdAt: t.Date(),
});

export const ReportQuery = t.Object({
  status: t.Optional(t.Union([t.Literal('open'), t.Literal('dismissed'), t.Literal('actioned')])),
});
export const ReportParams = t.Object({ reportId: t.String({ maxLength: 100 }) });
export const ReportDecision = t.Object({
  status: t.Union([t.Literal('dismissed'), t.Literal('actioned')]),
  note: t.Optional(t.String({ maxLength: 1000 })),
});
export const SuspensionBody = t.Object({ reason: t.String({ minLength: 1, maxLength: 500 }) });

/** The deployment's licence (adr/0190); never the licence text. */
export const LicenceInfo = t.Object({
  mode: t.Union([t.Literal('cloud'), t.Literal('self-hosted')]),
  status: t.Union([
    t.Literal('cloud'),
    t.Literal('missing'),
    t.Literal('invalid'),
    t.Literal('active'),
    t.Literal('grace'),
    t.Literal('expired'),
  ]),
  licence: t.Union([
    t.Object({
      id: t.String(),
      customer: t.String(),
      plan: t.String(),
      issuedAt: t.String(),
      expiresAt: t.String(),
    }),
    t.Null(),
  ]),
  problem: t.Union([t.String(), t.Null()]),
  readOnlyFrom: t.Union([t.String(), t.Null()]),
});

export const UsageReportQuery = t.Object({
  month: t.String({ pattern: '^\\d{4}-(0[1-9]|1[0-2])$', description: 'YYYY-MM (UTC)' }),
});

/** Counts only: no names, templates or data, so it can be sent to us as it is (adr/0190). */
export const UsageReport = t.Object({
  month: t.String(),
  licenceId: t.Union([t.String(), t.Null()]),
  workspaces: t.Integer(),
  documents: t.Integer(),
  pages: t.Integer(),
  testDocuments: t.Integer(),
  generatedAt: t.String(),
  /** SHA-256 of the other fields as canonical JSON, to spot a changed file. */
  digest: t.String(),
});

export const AdminWorkspaceParams = t.Object({ workspaceId: t.String({ maxLength: 100 }) });
export const AdminJobParams = t.Object({
  workspaceId: t.String({ maxLength: 100 }),
  jobId: t.String({ maxLength: 100 }),
});
export const PlanChange = t.Object({ plan: PlanSchema });
