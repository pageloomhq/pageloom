import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { CreditsError } from '../credits/credits.schema';
import { GenerateError } from '../generate/generate.schema';
import { HtmlRenderBody, HtmlValidateBody, HtmlValidation } from './html.schema';
import { htmlService } from './html.service';

const params = t.Object({ workspaceId: t.String() });

export const htmlRoutes = routes('/v1/workspaces/:workspaceId/html', {
  tag: 'HTML',
  errors: { ...GenerateError, ...CreditsError },
})
  .post(
    '/render',
    ({ params, body, headers }) =>
      htmlService.render(params.workspaceId, body, { idempotencyKey: headers['idempotency-key'] }),
    {
      params,
      body: HtmlRenderBody,
      // Costs credits, like generating from a template.
      guard: workspaceAccess({ content: ['write'] }, { key: 'generate' }),
      bodyLimit: '10mb',
      detail: {
        description:
          'HTML to PDF with the native renderer, streamed (application/pdf). `{{}}` placeholders are filled from `data`. Skipped features are listed in the `x-pageloom-warnings` header (URI-encoded JSON). One credit per page, once per Idempotency-Key.',
      },
    },
  )
  .post(
    '/validate',
    ({ body, set }) => {
      set.status = 200;
      return htmlService.validate(body);
    },
    {
      params,
      body: HtmlValidateBody,
      guard: workspaceAccess(undefined, { key: 'generate' }),
      response: HtmlValidation,
      bodyLimit: '10mb',
      idempotent: false,
      detail: {
        description:
          'Free dry run: checks the document and data, lists skipped features and, with layout, counts the pages.',
      },
    },
  );
