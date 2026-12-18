import { routes } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { CreditsError } from '../credits/credits.schema';
import { TemplateError, TemplateParams } from '../templates/templates.schema';
import { GenerateBody, GenerateError, ValidateBody, Validation } from './generate.schema';
import { generateService } from './generate.service';

// Generating costs credits, so it takes an editor; viewers read templates only.
const generate = workspaceAccess({ content: ['write'] }, { key: 'generate' });

export const generateRoutes = routes('/v1/workspaces/:workspaceId/templates', {
  tag: 'Generate',
  errors: { ...TemplateError, ...GenerateError, ...CreditsError },
})
  .post(
    '/:templateId/validate',
    ({ params, body, set }) => {
      // A check, not a creation.
      set.status = 200;
      return generateService.validate(params.templateId, body);
    },
    {
      params: TemplateParams,
      body: ValidateBody,
      // Any member may check data: a dry run is free and writes nothing.
      guard: workspaceAccess(undefined, { key: 'generate' }),
      response: Validation,
      bodyLimit: '10mb',
      idempotent: false,
      detail: {
        description:
          'Free dry run: checks the data against the version (every problem at once) and, with layout, lays it out without making a PDF.',
      },
    },
  )
  .post(
    '/:templateId/generate',
    ({ params, body, headers }) =>
      generateService.generate(params.workspaceId, params.templateId, body, {
        idempotencyKey: headers['idempotency-key'],
      }),
    {
      params: TemplateParams,
      body: GenerateBody,
      guard: generate,
      bodyLimit: '10mb',
      detail: {
        description:
          'One PDF now, streamed (application/pdf). Pin an environment or a version number. Costs one credit per page, taken once per Idempotency-Key; refunded when the PDF is not finished.',
      },
    },
  );
