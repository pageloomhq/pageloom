import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { DesignSettings } from './design-check.schema';
import { designCheckService } from './design-check.service';

const read = workspaceAccess(undefined, { embed: true });
// The settings apply to every template of the workspace: an admin's choice, like other settings.
const admin = workspaceAccess({ workspace: ['update'] });
const params = t.Object({ workspaceId: t.String() });

export const designCheckRoutes = routes('/v1/workspaces/:workspaceId', { tag: 'Design check' })
  .get('/design-check', () => designCheckService.settings(), {
    params,
    guard: read,
    response: DesignSettings,
    detail: { description: "The workspace's design check settings; left out, the defaults apply." },
  })
  .put(
    '/design-check',
    ({ params, body }) => designCheckService.setSettings(params.workspaceId, body),
    {
      params,
      body: DesignSettings,
      guard: admin,
      response: DesignSettings,
      detail: {
        description:
          'Sets the medium, the rules turned off and the thresholds of the design check. Owners and admins only.',
      },
    },
  );
