import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import {
  Deploy,
  Deployment,
  DraftSave,
  DraftSaved,
  EnvironmentParams,
  NewTemplate,
  ResolveQuery,
  TemplateDetail,
  TemplateError,
  TemplateParams,
  TemplateSummary,
  VersionDetail,
  VersionParams,
  VersionSummary,
} from './templates.schema';
import { templatesService } from './templates.service';

const read = workspaceAccess();
const write = workspaceAccess({ content: ['write'] });
const release = workspaceAccess({ content: ['release'] });
/** Staging is an editor's to change; production needs `release` (owners and admins). */
const deployTo = (environment: string) => (environment === 'production' ? release : write);

export const templatesRoutes = routes('/v1/workspaces/:workspaceId/templates', {
  tag: 'Templates',
  errors: TemplateError,
})
  .get('/', () => templatesService.list(), {
    params: t.Object({ workspaceId: t.String() }),
    beforeHandle: read,
    response: t.Array(TemplateSummary),
  })
  .post('/', ({ body, user }) => templatesService.create(user.id, body), {
    params: t.Object({ workspaceId: t.String() }),
    body: NewTemplate,
    beforeHandle: write,
    response: TemplateDetail,
    bodyLimit: '5mb',
  })
  .get('/:templateId', ({ params }) => templatesService.get(params.templateId), {
    params: TemplateParams,
    beforeHandle: read,
    response: TemplateDetail,
  })
  .put(
    '/:templateId/draft',
    ({ params, body }) => templatesService.saveDraft(params.templateId, body),
    {
      params: TemplateParams,
      body: DraftSave,
      beforeHandle: write,
      response: DraftSaved,
      bodyLimit: '5mb',
    },
  )
  .post(
    '/:templateId/publish',
    ({ params, user }) => templatesService.publish(params.templateId, user.id),
    {
      params: TemplateParams,
      beforeHandle: write,
      response: VersionSummary,
    },
  )
  .get('/:templateId/versions', ({ params }) => templatesService.versions(params.templateId), {
    params: TemplateParams,
    beforeHandle: read,
    response: t.Array(VersionSummary),
  })
  .get(
    '/:templateId/versions/:number',
    ({ params }) => templatesService.version(params.templateId, params.number),
    { params: VersionParams, beforeHandle: read, response: VersionDetail },
  )
  .get(
    '/:templateId/deployments',
    ({ params }) => templatesService.deployments(params.templateId),
    {
      params: TemplateParams,
      beforeHandle: read,
      response: t.Array(Deployment),
    },
  )
  .put(
    '/:templateId/environments/:environment',
    ({ params, body, user }) =>
      templatesService.deploy(params.templateId, params.environment, body.version, user.id),
    {
      params: EnvironmentParams,
      body: Deploy,
      beforeHandle: ({ params }) => deployTo(params.environment)(),
      response: Deployment,
    },
  )
  .post(
    '/:templateId/environments/:environment/rollback',
    ({ params, user }) => templatesService.rollback(params.templateId, params.environment, user.id),
    {
      params: EnvironmentParams,
      beforeHandle: ({ params }) => deployTo(params.environment)(),
      response: Deployment,
    },
  )
  .get(
    '/:templateId/resolve',
    ({ params, query }) => templatesService.resolve(params.templateId, query),
    { params: TemplateParams, query: ResolveQuery, beforeHandle: read, response: VersionDetail },
  );
