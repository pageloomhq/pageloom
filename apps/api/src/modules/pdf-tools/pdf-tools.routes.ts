import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { CreditsError } from '../credits/credits.schema';
import { GenerateError } from '../generate/generate.schema';
import { PdfEditBody } from './pdf-tools.schema';
import { pdfToolsService } from './pdf-tools.service';

const params = t.Object({ workspaceId: t.String() });

export const pdfToolsRoutes = routes('/v1/workspaces/:workspaceId/pdf', {
  tag: 'PDF tools',
  errors: { ...GenerateError, ...CreditsError },
}).post(
  '/edit',
  ({ params, body, headers }) =>
    pdfToolsService.edit(params.workspaceId, body, { idempotencyKey: headers['idempotency-key'] }),
  {
    params,
    body: PdfEditBody,
    guard: workspaceAccess({ content: ['write'] }, { key: 'generate' }),
    detail: {
      description:
        'Merges, splits, reorders and rotates the pages of PDF assets into one new PDF (application/pdf), with an optional password. Pages are copied as they are: text stays selectable. One credit per page of the new file, once per Idempotency-Key; a test key is free up to 3 pages.',
    },
  },
);
