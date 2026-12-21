import { routes, t } from 'temenos';
import { notEmbedded, workspaceAccess } from '../../common/guards/workspace-access';
import {
  Workspace,
  WorkspaceDetail,
  WorkspaceMember,
  WorkspaceParams,
  WorkspaceSettings,
  WorkspaceSettingsPatch,
} from './workspaces.schema';
import { workspacesService } from './workspaces.service';

// Creating workspaces, invitations and member roles are Better Auth's routes under
// /api/auth/organization; these are Pageloom's own.
export const workspacesRoutes = routes('/v1/workspaces', { tag: 'Workspaces' })
  .get('/', ({ user }) => workspacesService.listMine(user.id), {
    response: t.Array(Workspace),
    guard: notEmbedded,
  })
  .get('/:workspaceId', ({ params, user }) => workspacesService.get(params.workspaceId, user.id), {
    params: WorkspaceParams,
    guard: workspaceAccess(),
    response: WorkspaceDetail,
  })
  .patch(
    '/:workspaceId/settings',
    ({ params, user, body }) => workspacesService.updateSettings(params.workspaceId, user, body),
    {
      params: WorkspaceParams,
      body: WorkspaceSettingsPatch,
      guard: workspaceAccess({ workspace: ['update'] }),
      response: WorkspaceSettings,
    },
  )
  .get('/:workspaceId/members', ({ params }) => workspacesService.members(params.workspaceId), {
    params: WorkspaceParams,
    guard: workspaceAccess(),
    response: t.Array(WorkspaceMember),
  });
