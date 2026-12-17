import { routes } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { TemplateError, TemplateParams } from '../templates/templates.schema';
import { GenerateBody, GenerateError } from './generate.schema';
import { generateService } from './generate.service';

// Generating will cost credits (3.5), so it takes an editor; viewers read templates only.
const generate = workspaceAccess({ content: ['write'] });

export const generateRoutes = routes('/v1/workspaces/:workspaceId/templates', {
  tag: 'Generate',
  errors: { ...TemplateError, ...GenerateError },
}).post(
  '/:templateId/generate',
  ({ params, body }) => generateService.generate(params.templateId, body),
  {
    params: TemplateParams,
    body: GenerateBody,
    beforeHandle: generate,
    bodyLimit: '10mb',
    detail: {
      description:
        'One PDF now, streamed (application/pdf). Pin an environment or a version number.',
    },
  },
);
