import { errors, t } from 'temenos';

export const Environment = t.Union([t.Literal('staging'), t.Literal('production')], {
  description: 'Where a published version is served. The draft is the third environment.',
});

/** A template as model v2 JSON, or an HTML template; checked by the service, not by this schema. */
const TemplateJson = t.Record(t.String(), t.Unknown(), {
  description:
    'A template: model v2 (docs/design/model.md), or `{ kind: "html", html, css, header, footer, page, ... }` (adr/0145)',
});

export const LintIssue = t.Object({
  code: t.String(),
  severity: t.String(),
  message: t.String(),
  path: t.Optional(t.String()),
});

export const TemplateSummary = t.Object({
  id: t.String(),
  name: t.String(),
  /** `html` for an HTML template, else `designed`. */
  kind: t.Union([t.Literal('designed'), t.Literal('html')]),
  draftRevision: t.Integer(),
  latestVersion: t.Union([t.Integer(), t.Null()]),
  environments: t.Object({
    staging: t.Union([t.Integer(), t.Null()]),
    production: t.Union([t.Integer(), t.Null()]),
  }),
  updatedAt: t.Date(),
});

export const TemplateDetail = t.Composite([
  TemplateSummary,
  t.Object({ draft: TemplateJson, warnings: t.Array(LintIssue) }),
]);

export const NewTemplate = t.Object({
  name: t.String({ minLength: 1, maxLength: 200 }),
  template: t.Optional(TemplateJson),
});

export const DraftSave = t.Object({
  template: TemplateJson,
  /** The revision this save started from; another save in between is a 409. */
  revision: t.Integer({ minimum: 1 }),
});

export const DraftSaved = t.Object({ revision: t.Integer(), warnings: t.Array(LintIssue) });

export const VersionSummary = t.Object({
  number: t.Integer(),
  hash: t.String(),
  engineVersion: t.String(),
  profile: t.String(),
  requires: t.Object({ engine: t.String(), plugins: t.Record(t.String(), t.Integer()) }),
  createdAt: t.Date(),
});

export const VersionDetail = t.Composite([VersionSummary, t.Object({ template: TemplateJson })]);

export const Deployment = t.Object({
  environment: Environment,
  version: t.Integer(),
  rollback: t.Boolean(),
  createdAt: t.Date(),
});

export const Deploy = t.Object({ version: t.Integer({ minimum: 1 }) });

export const TemplateParams = t.Object({ workspaceId: t.String(), templateId: t.String() });
export const VersionParams = t.Object({
  workspaceId: t.String(),
  templateId: t.String(),
  number: t.Numeric({ minimum: 1 }),
});
export const EnvironmentParams = t.Object({
  workspaceId: t.String(),
  templateId: t.String(),
  environment: Environment,
});

/** Pin to an environment or to a version number; one of the two. */
export const ResolveQuery = t.Object({
  environment: t.Optional(Environment),
  version: t.Optional(t.Numeric({ minimum: 1 })),
});

export const TemplateError = errors({
  TEMPLATE_INVALID: [422, 'The template is not valid.'],
  TEMPLATE_NOT_PUBLISHABLE: [422, 'The template has errors that stop it from being published.'],
  DRAFT_CHANGED: [409, 'The draft was saved by someone else since this revision.'],
  NOT_DEPLOYED: [404, 'Nothing is deployed to this environment.'],
  NOTHING_TO_ROLL_BACK: [409, 'This environment has no earlier version to go back to.'],
  TEMPLATE_CANNOT_RENDER: [409, 'This engine cannot render this version.'],
  PIN_ONE: [400, 'Give either environment or version.'],
});
