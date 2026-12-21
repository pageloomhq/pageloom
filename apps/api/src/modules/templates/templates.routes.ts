import { type RouteGuard, routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { NEXT_CURSOR, PageQuery } from '../../common/paging';
import { DesignCheck } from '../design-check/design-check.schema';
import { designCheckService } from '../design-check/design-check.service';
import {
  Deploy,
  Deployment,
  DraftSave,
  DraftSaved,
  EnvironmentParams,
  NewTemplate,
  Publish,
  ResolveQuery,
  TemplateDetail,
  TemplateError,
  TemplateListQuery,
  TemplateParams,
  TemplateSummary,
  TemplateUpdate,
  VersionDetail,
  VersionParams,
  VersionSummary,
} from './templates.schema';
import { templatesService } from './templates.service';

const read = workspaceAccess();
const write = workspaceAccess({ content: ['write'] }, { key: 'templates' });
const release = workspaceAccess({ content: ['release'] }, { key: 'release' });
/** Staging is an editor's to change; production needs `release` (owners and admins). */
// A guard sees the path as sent, before validation (which trims and decodes it): only an exact
// `staging` takes `write`; anything else needs `release`, and a made-up environment is then refused.
const deployTo: RouteGuard = (context) =>
  (context.params.environment === 'staging' ? write : release)(context);

export const templatesRoutes = routes('/v1/workspaces/:workspaceId/templates', {
  tag: 'Templates',
  errors: TemplateError,
})
  .get(
    '/',
    async ({ query, set }) => {
      const { items, next } = await templatesService.list(query);
      if (next) set.headers[NEXT_CURSOR] = next;
      return items;
    },
    {
      params: t.Object({ workspaceId: t.String() }),
      query: TemplateListQuery,
      guard: read,
      response: t.Array(TemplateSummary),
    },
  )
  .post('/', ({ body, user }) => templatesService.create(user.id, body), {
    params: t.Object({ workspaceId: t.String() }),
    body: NewTemplate,
    guard: write,
    response: TemplateDetail,
    bodyLimit: '5mb',
  })
  .get('/:templateId', ({ params }) => templatesService.get(params.templateId), {
    params: TemplateParams,
    guard: read,
    response: TemplateDetail,
  })
  .patch('/:templateId', ({ params, body }) => templatesService.update(params.templateId, body), {
    params: TemplateParams,
    body: TemplateUpdate,
    guard: write,
    response: TemplateSummary,
    detail: {
      description: 'Renames the template, moves it to another folder or changes its tags.',
    },
  })
  .put(
    '/:templateId/draft',
    ({ params, body }) => templatesService.saveDraft(params.templateId, body),
    {
      params: TemplateParams,
      body: DraftSave,
      guard: write,
      response: DraftSaved,
      bodyLimit: '5mb',
    },
  )
  .post(
    '/:templateId/publish',
    ({ params, user, body }) =>
      templatesService.publish(params.templateId, user.id, {
        acceptBreaking: body?.acceptBreaking === true,
      }),
    {
      params: TemplateParams,
      body: Publish,
      guard: write,
      response: VersionSummary,
      detail: {
        description:
          'Publishes the draft as the next version. Lint, design check and plugin errors stop it; so does a breaking data schema change unless `acceptBreaking` (see `POST .../regression`).',
      },
    },
  )
  .get(
    '/:templateId/versions',
    async ({ params, query, set }) => {
      const { items, next } = await templatesService.versions(params.templateId, query);
      if (next) set.headers[NEXT_CURSOR] = next;
      return items;
    },
    {
      params: TemplateParams,
      query: t.Object(PageQuery),
      guard: read,
      response: t.Array(VersionSummary),
    },
  )
  .get(
    '/:templateId/versions/:number',
    ({ params }) => templatesService.version(params.templateId, params.number),
    { params: VersionParams, guard: read, response: VersionDetail },
  )
  .get(
    '/:templateId/deployments',
    ({ params }) => templatesService.deployments(params.templateId),
    {
      params: TemplateParams,
      guard: read,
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
      guard: deployTo,
      response: Deployment,
    },
  )
  .post(
    '/:templateId/environments/:environment/rollback',
    ({ params, user }) => templatesService.rollback(params.templateId, params.environment, user.id),
    {
      params: EnvironmentParams,
      guard: deployTo,
      response: Deployment,
    },
  )
  .get(
    '/:templateId/resolve',
    ({ params, query }) => templatesService.resolve(params.templateId, query),
    { params: TemplateParams, query: ResolveQuery, guard: read, response: VersionDetail },
  )
  .post(
    '/:templateId/check',
    async ({ params }) =>
      designCheckService.check(await templatesService.draftOf(params.templateId)),
    {
      params: TemplateParams,
      guard: read,
      response: DesignCheck,
      detail: {
        description:
          'Lints the draft and lays it out with its sample data for the design check (adr/0161): contrast, text size, picture resolution, page edges, overlaps, fonts, alternative text, placeholders and shrunk text. Free; errors stop publishing.',
      },
    },
  );
