import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { CreditsError } from '../credits/credits.schema';
import { GenerateError } from '../generate/generate.schema';
import { TemplateError } from '../templates/templates.schema';
import {
  DeclineBody,
  NewSigningAnswer,
  NewSigningRequest,
  SignBody,
  SignerTokenParams,
  SigningError,
  SigningPage,
  SigningParams,
  SigningRequest,
  SigningTemplateParams,
} from './signing.schema';
import { signingService } from './signing.service';

const write = workspaceAccess({ content: ['write'] });

export const signingRoutes = routes('/v1/workspaces/:workspaceId', {
  tag: 'E-signature',
  errors: { ...SigningError, ...GenerateError, ...CreditsError, ...TemplateError },
})
  .post(
    '/templates/:templateId/signing-requests',
    ({ params, body, user, request }) =>
      signingService.create(user?.id ?? null, params.templateId, body, {
        idempotencyKey: request.headers.get('idempotency-key') ?? undefined,
      }),
    {
      params: SigningTemplateParams,
      body: NewSigningRequest,
      bodyLimit: '1mb',
      guard: write,
      response: NewSigningAnswer,
      detail: {
        description:
          'Sends the version, filled with the data, to people to sign (adr/0222): one after another (`sequential`, the default) or all at once. Each signer signs the signature blocks named in `fields`. The document is charged once, now, one credit per page; a test key is free and marks it TEST. Each signer asked now gets their link by mail (mocked) and in `links`, shown this once; the signing page is `/s/<token>`.',
      },
    },
  )
  .get('/signing-requests', () => signingService.list(), {
    params: t.Object({ workspaceId: t.String() }),
    guard: workspaceAccess(),
    response: t.Array(SigningRequest),
    detail: { description: 'The latest 200 signing requests, newest first.' },
  })
  .get('/signing-requests/:requestId', ({ params }) => signingService.get(params.requestId), {
    params: SigningParams,
    guard: workspaceAccess(),
    response: SigningRequest,
  })
  .get('/signing-requests/:requestId/pdf', ({ params }) => signingService.pdf(params.requestId), {
    params: SigningParams,
    guard: workspaceAccess(),
    detail: {
      description:
        'The document as it stands (application/pdf): with the signatures given so far, and once everyone has signed, with the signing record page at the end. Not charged again.',
    },
  })
  .post(
    '/signing-requests/:requestId/cancel',
    ({ params, set }) => {
      set.status = 200;
      return signingService.cancel(params.requestId);
    },
    {
      params: SigningParams,
      guard: write,
      response: { 200: SigningRequest },
      detail: { description: "Closes a pending request; the signers' links stop." },
    },
  );

// Public: anyone with a signer's link. Unknown links, and those of a suspended workspace, are 404.
export const signingPublicRoutes = routes('/v1/public/signing', {
  tag: 'E-signature',
  errors: { ...SigningError, ...GenerateError },
})
  .get('/:token', ({ params }) => signingService.page(params.token), {
    public: true,
    params: SignerTokenParams,
    response: SigningPage,
    rateLimit: { max: 60, per: '1m' },
    detail: { description: "The signer's page: the document's name, their fields and progress." },
  })
  .get('/:token/pdf', ({ params }) => signingService.signerPdf(params.token), {
    public: true,
    params: SignerTokenParams,
    rateLimit: { max: 30, per: '10m' },
    detail: { description: 'The document to read before signing, or signed once everyone has.' },
  })
  .post(
    '/:token/sign',
    ({ params, body, set }) => {
      set.status = 200;
      return signingService.sign(params.token, body);
    },
    {
      public: true,
      params: SignerTokenParams,
      body: SignBody,
      bodyLimit: '256kb',
      idempotent: false,
      rateLimit: { max: 10, per: '10m' },
      response: { 200: SigningPage },
      detail: {
        description:
          'Signs with a typed name or drawn strokes, agreeing to sign electronically. In turn, the next signer is asked.',
      },
    },
  )
  .post(
    '/:token/decline',
    ({ params, body, set }) => {
      set.status = 200;
      return signingService.decline(params.token, body.reason);
    },
    {
      public: true,
      params: SignerTokenParams,
      body: DeclineBody,
      idempotent: false,
      rateLimit: { max: 10, per: '10m' },
      response: { 200: SigningPage },
      detail: { description: 'Declines to sign: the request closes for everyone.' },
    },
  );
