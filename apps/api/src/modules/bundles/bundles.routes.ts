import { routes } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { TemplateError } from '../templates/templates.schema';
import { BundleParams, BundleQuery } from './bundles.schema';
import { bundlesService } from './bundles.service';

export const bundlesRoutes = routes('/v1/workspaces/:workspaceId/templates', {
  tag: 'Templates',
  errors: TemplateError,
}).get(
  '/:templateId/export',
  ({ params, query }) => bundlesService.export(params.templateId, query),
  {
    params: BundleParams,
    query: BundleQuery,
    guard: workspaceAccess(),
    timeout: '1m',
    detail: {
      description:
        'The template (the draft, or a published `version`) as a zip bundle: `manifest.json`, `template.json`, the pictures and PDFs it uses and its own fonts. Import it into another workspace or install with `POST .../templates/import` and `format: "bundle"`.',
    },
  },
);
