import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { AuditPage, AuditQuery, Verification } from './audit.schema';
import { auditService, sealAuditLog } from './audit.service';

// Owners and admins only: the log names members and what they did.
const read = workspaceAccess({ audit: ['read'] }, { key: 'audit' });
const params = t.Object({ workspaceId: t.String() });

export const auditRoutes = routes('/v1/workspaces/:workspaceId/audit-events', { tag: 'Audit' })
  .use(sealAuditLog)
  .get('/', ({ query }) => auditService.list(query), {
    params,
    query: AuditQuery,
    guard: read,
    response: AuditPage,
    detail: { description: 'Audit events, newest first; filter by action, actor, target or time.' },
  })
  .get('/export', ({ query }) => auditService.export(query), {
    params,
    query: AuditQuery,
    guard: read,
    detail: {
      description: 'The filtered events as JSON lines (application/x-ndjson), oldest first.',
    },
  })
  .get('/verify', () => auditService.verify(), {
    params,
    guard: read,
    response: Verification,
    detail: {
      description: "Checks the workspace's hash chain and names the first event that breaks it.",
    },
  });
