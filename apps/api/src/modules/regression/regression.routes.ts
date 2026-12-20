import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { Regression, RegressionBody } from './regression.schema';
import { regressionService } from './regression.service';

const read = workspaceAccess();

export const regressionRoutes = routes('/v1/workspaces/:workspaceId/templates', {
  tag: 'Templates',
}).post(
  '/:templateId/regression',
  ({ params, body }) => regressionService.compare(params.templateId, body?.against),
  {
    params: t.Object({ workspaceId: t.String(), templateId: t.String() }),
    body: RegressionBody,
    guard: read,
    response: Regression,
    timeout: '2m',
    detail: {
      description:
        "Regression check before publishing (adr/0162): lays out each of the draft's sample data sets with the published version (latest, or `against`) and with the draft, and lists the pages that draw differently, page-count changes, new and gone warnings, breaking data schema changes and engine notes. Free; nothing is stored.",
    },
  },
);
