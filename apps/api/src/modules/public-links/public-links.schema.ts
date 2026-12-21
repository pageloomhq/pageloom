import { errors, t } from 'temenos';
import { Environment } from '../templates/templates.schema';

export const PublicLink = t.Object({
  id: t.String(),
  templateId: t.String(),
  name: t.String(),
  /** The link fills what this environment serves now. */
  environment: Environment,
  /** `live` PDFs are charged to the workspace; `test` ones are free and watermarked. */
  mode: t.Union([t.Literal('live'), t.Literal('test')]),
  /** The token's first characters, such as `pf_Ab3d…`. */
  preview: t.String(),
  createdBy: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
  expiresAt: t.Union([t.Date(), t.Null()]),
  maxUses: t.Union([t.Integer(), t.Null()]),
  uses: t.Integer(),
  revokedAt: t.Union([t.Date(), t.Null()]),
  status: t.Union([
    t.Literal('active'),
    t.Literal('expired'),
    t.Literal('used'),
    t.Literal('revoked'),
  ]),
});

/** A link with its token, answered once: when it is made. */
export const PublicLinkWithToken = t.Composite([
  PublicLink,
  t.Object({
    token: t.String(),
    /** The studio page that serves the form: `/f/<token>`. */
    path: t.String(),
  }),
]);

export const NewPublicLink = t.Object({
  name: t.String({ minLength: 1, maxLength: 100 }),
  /** Default `production`. */
  environment: t.Optional(Environment),
  /** Live links (charged) are made by owners and admins; editors make test links. */
  mode: t.Union([t.Literal('live'), t.Literal('test')]),
  expiresAt: t.Optional(t.Date()),
  maxUses: t.Optional(t.Integer({ minimum: 1, maximum: 1_000_000 })),
});

export const PublicLinkParams = t.Object({ workspaceId: t.String(), linkId: t.String() });
export const LinkTemplateParams = t.Object({ workspaceId: t.String(), templateId: t.String() });
export const TokenParams = t.Object({ token: t.String({ minLength: 10, maxLength: 100 }) });

/** What the public form page needs: never the template, its sample data or the workspace. */
export const PublicForm = t.Object({
  name: t.String(),
  dataSchema: t.Union([t.Record(t.String(), t.Unknown()), t.Null()]),
  /** A test link's PDFs carry a TEST mark. */
  test: t.Boolean(),
});

export const PublicPdfBody = t.Object({
  data: t.Unknown({ description: 'Data JSON for the form' }),
});

export const ReportBody = t.Object({
  reason: t.Union([
    t.Literal('spam'),
    t.Literal('phishing'),
    t.Literal('illegal'),
    t.Literal('other'),
  ]),
  details: t.Optional(t.String({ maxLength: 1000 })),
});

export const PublicLinkError = errors({
  FORM_NOT_FOUND: [404, 'This form link does not exist, has expired or has been turned off.'],
  TOO_MANY_LINKS: [409, 'The workspace has as many active form links as it may have.'],
  LINK_INVALID: [400, 'The link settings are not valid.'],
  /** The workspace is out of credits; the public never sees its balance. */
  FORM_UNAVAILABLE: [503, 'This form cannot make PDFs right now. Try again later.'],
  /** The link's or the workspace's daily number of form PDFs is reached. */
  FORM_BUSY: [429, 'This form has made as many PDFs as it may today. Try again tomorrow.'],
});
