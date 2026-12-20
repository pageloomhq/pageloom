import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { CreditsError } from '../credits/credits.schema';
import { GenerateError } from '../generate/generate.schema';
import { TemplateError } from '../templates/templates.schema';
import {
  LinkTemplateParams,
  NewPublicLink,
  PublicForm,
  PublicLink,
  PublicLinkError,
  PublicLinkParams,
  PublicLinkWithToken,
  PublicPdfBody,
  ReportBody,
  TokenParams,
} from './public-links.schema';
import { publicLinksService } from './public-links.service';

// Editors make test links and turn links off; live links also need owner or admin (checked in the
// service). Browser sessions only: no API key makes links.
const write = workspaceAccess({ content: ['write'] });

export const publicLinksRoutes = routes('/v1/workspaces/:workspaceId', {
  tag: 'Form links',
  errors: { ...PublicLinkError, ...TemplateError },
})
  .post(
    '/templates/:templateId/public-links',
    ({ params, body, user }) => publicLinksService.create(user.id, params.templateId, body),
    {
      params: LinkTemplateParams,
      body: NewPublicLink,
      guard: write,
      response: PublicLinkWithToken,
      detail: {
        description:
          'Makes a public form link for the template (adr/0163). The token is in this answer only; the form is served at `/f/<token>`.',
      },
    },
  )
  .get(
    '/templates/:templateId/public-links',
    ({ params }) => publicLinksService.list(params.templateId),
    { params: LinkTemplateParams, guard: workspaceAccess(), response: t.Array(PublicLink) },
  )
  .delete('/public-links/:linkId', ({ params }) => publicLinksService.revoke(params.linkId), {
    params: PublicLinkParams,
    guard: write,
    response: PublicLink,
    detail: { description: 'Turns the link off at once; it stays listed as revoked.' },
  });

// Public: anyone with the token. Unknown, expired, used-up and revoked links are the same 404.
export const publicFormsRoutes = routes('/v1/public/forms', {
  tag: 'Public forms',
  errors: { ...PublicLinkError, ...GenerateError, ...CreditsError },
})
  .get('/:token', ({ params }) => publicLinksService.form(params.token), {
    public: true,
    params: TokenParams,
    response: PublicForm,
    rateLimit: { max: 60, per: '1m' },
    detail: { description: "The form's name and data schema; never the template itself." },
  })
  .post(
    '/:token/report',
    ({ params, body, set }) => {
      set.status = 202;
      return publicLinksService.report(params.token, body);
    },
    {
      public: true,
      params: TokenParams,
      body: ReportBody,
      bodyLimit: '16kb',
      rateLimit: { max: 5, per: '10m' },
      response: { 202: t.Object({ received: t.Literal(true) }) },
      detail: {
        description:
          'Reports the form to Pageloom (spam, phishing, illegal content); staff review it (adr/0189).',
      },
    },
  )
  .post('/:token/pdf', ({ params, body }) => publicLinksService.pdf(params.token, body.data), {
    public: true,
    params: TokenParams,
    body: PublicPdfBody,
    bodyLimit: '1mb',
    idempotent: false,
    rateLimit: { max: 20, per: '10m' },
    detail: {
      description:
        'Checks the data against the form and streams the PDF (application/pdf). A live link charges the workspace one credit per page; refused data is never charged.',
    },
  });
