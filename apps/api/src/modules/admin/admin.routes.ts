import { routes, t } from 'temenos';
import { AuditPage, AuditQuery } from '../audit/audit.schema';
import {
  AbuseReport,
  AdminJob,
  AdminJobParams,
  AdminSearch,
  AdminWorkspace,
  AdminWorkspaceParams,
  LicenceInfo,
  PlanChange,
  PlanSchema,
  ReportDecision,
  ReportParams,
  ReportQuery,
  SuspensionBody,
  UsageReport,
  UsageReportQuery,
  UserHit,
  WorkspaceHit,
} from './admin.schema';
import { adminService } from './admin.service';

// Platform staff only (`user.role = 'admin'`), and left out of the public reference (adr/0164).
const staff = { role: 'admin', detail: { hide: true } } as const;

export const adminRoutes = routes('/v1/admin', { tag: 'Admin' })
  .get('/licence', () => adminService.licence(), { ...staff, response: LicenceInfo })
  .get('/usage-report', ({ query }) => adminService.usageReport(query.month), {
    ...staff,
    query: UsageReportQuery,
    response: UsageReport,
  })
  .get('/workspaces', ({ query }) => adminService.workspaces(query.q), {
    ...staff,
    query: AdminSearch,
    response: t.Array(WorkspaceHit),
  })
  .get('/users', ({ query }) => adminService.users(query.q), {
    ...staff,
    query: AdminSearch,
    response: t.Array(UserHit),
  })
  .get('/workspaces/:workspaceId', ({ params }) => adminService.workspace(params.workspaceId), {
    ...staff,
    params: AdminWorkspaceParams,
    response: AdminWorkspace,
  })
  .get(
    '/workspaces/:workspaceId/jobs/:jobId',
    ({ params }) => adminService.job(params.workspaceId, params.jobId),
    { ...staff, params: AdminJobParams, response: AdminJob },
  )
  .get(
    '/workspaces/:workspaceId/audit-events',
    ({ params, query }) => adminService.audit(params.workspaceId, query),
    { ...staff, params: AdminWorkspaceParams, query: AuditQuery, response: AuditPage },
  )
  .put(
    '/workspaces/:workspaceId/plan',
    ({ params, body }) => adminService.setPlan(params.workspaceId, body.plan),
    {
      ...staff,
      params: AdminWorkspaceParams,
      body: PlanChange,
      response: t.Object({ plan: PlanSchema }),
    },
  )
  .put(
    '/workspaces/:workspaceId/suspension',
    ({ params, body }) => adminService.suspend(params.workspaceId, body.reason),
    {
      ...staff,
      params: AdminWorkspaceParams,
      body: SuspensionBody,
      response: t.Object({ suspended: t.Boolean() }),
    },
  )
  .delete(
    '/workspaces/:workspaceId/suspension',
    ({ params }) => adminService.unsuspend(params.workspaceId),
    { ...staff, params: AdminWorkspaceParams, response: t.Object({ suspended: t.Boolean() }) },
  )
  .get('/reports', ({ query }) => adminService.reports(query.status), {
    ...staff,
    query: ReportQuery,
    response: t.Array(AbuseReport),
  })
  .post(
    '/reports/:reportId',
    ({ params, body, set }) => {
      set.status = 200;
      return adminService.decideReport(params.reportId, body);
    },
    { ...staff, params: ReportParams, body: ReportDecision, response: AbuseReport },
  );
