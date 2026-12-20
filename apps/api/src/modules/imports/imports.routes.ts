import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { AssetError } from '../assets/assets.schema';
import { TemplateError } from '../templates/templates.schema';
import { ImportBody, ImportError, ImportResult } from './imports.schema';
import { importsService } from './imports.service';

export const importsRoutes = routes('/v1/workspaces/:workspaceId/templates/import', {
  tag: 'Templates',
  errors: { ...ImportError, ...TemplateError, ...AssetError },
}).post('/', ({ body, user }) => importsService.import(user.id, body), {
  params: t.Object({ workspaceId: t.String() }),
  body: ImportBody,
  // A new template, like creating one.
  guard: workspaceAccess({ content: ['write'] }, { key: 'templates' }),
  response: ImportResult,
  bodyLimit: '50mb',
  timeout: '2m',
  detail: {
    description:
      'Imports a pdfme template, an HTML document, a fillable PDF (uploaded first as an asset) or a Pageloom template bundle (base64) as a new draft template, with a report of what was lost or approximated. Pictures, PDFs and bundled fonts become assets of this workspace.',
  },
});
