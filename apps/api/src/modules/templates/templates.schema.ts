import { errors, t } from 'temenos';
import { PageQuery } from '../../common/paging';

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

/** `''` for the top, else up to 5 names joined by `/`. */
export const Folder = t.String({
  maxLength: 300,
  pattern: '^$|^[^/\\x00-\\x1f]{1,60}(/[^/\\x00-\\x1f]{1,60}){0,4}$',
  description: 'Where the dashboard files the template: `""` for the top, or names joined by `/`.',
});

export const Tags = t.Array(
  t.String({ minLength: 1, maxLength: 40, pattern: '^[^,\\x00-\\x1f]+$' }),
  {
    maxItems: 20,
    description: 'Labels for filtering; stored lower case, without duplicates.',
  },
);

export const TemplateSummary = t.Object({
  id: t.String(),
  name: t.String(),
  folder: t.String(),
  tags: t.Array(t.String()),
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
  /** A starter's ID (`GET /v1/starters`) to copy, in place of `template` (adr/0163). */
  starter: t.Optional(
    t.String({ maxLength: 60, description: 'Starts from this starter (`GET /v1/starters`).' }),
  ),
  folder: t.Optional(Folder),
  tags: t.Optional(Tags),
});

/** Renames, moves or relabels a template; the draft is saved with `PUT .../draft`. */
export const TemplateUpdate = t.Object({
  name: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  folder: t.Optional(Folder),
  tags: t.Optional(Tags),
});

export const TemplateListQuery = t.Object({
  /** Part of the name, any case. */
  q: t.Optional(t.String({ maxLength: 200 })),
  /** This folder and the folders inside it. */
  folder: t.Optional(Folder),
  tag: t.Optional(t.String({ maxLength: 40 })),
  ...PageQuery,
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

/** Optional: a publish with no body is refused only by problems and breaking schema changes. */
export const Publish = t.Optional(
  t.Object({
    acceptBreaking: t.Optional(
      t.Boolean({
        description:
          'Publish although the data schema changes in ways that may refuse data the latest version accepts (adr/0162).',
      }),
    ),
  }),
);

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
  SCHEMA_BREAKING: [
    409,
    'The data schema changes in ways that may refuse data the latest version accepts; publish again with acceptBreaking to go ahead.',
  ],
  DRAFT_CHANGED: [409, 'The draft was saved by someone else since this revision.'],
  APPROVAL_REQUIRED: [
    409,
    'This template needs approved review before it is published; ask for review of the draft as it is.',
  ],
  NOT_DEPLOYED: [404, 'Nothing is deployed to this environment.'],
  NOTHING_TO_ROLL_BACK: [409, 'This environment has no earlier version to go back to.'],
  TEMPLATE_CANNOT_RENDER: [409, 'This engine cannot render this version.'],
  PIN_ONE: [400, 'Give either environment or version.'],
  ONE_SOURCE: [400, 'Give either template or starter, not both.'],
});
