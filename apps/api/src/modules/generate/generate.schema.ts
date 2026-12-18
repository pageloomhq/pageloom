import { errors, t } from 'temenos';
import { Environment } from '../templates/templates.schema';

export const GenerateBody = t.Object({
  environment: t.Optional(Environment),
  version: t.Optional(t.Integer({ minimum: 1 })),
  /** The data the template is filled with; checked against its data schema from 3.4. */
  data: t.Unknown({ description: 'Data JSON for the template' }),
  /** The name the file is offered under; characters other than letters, digits, `.`, `_` and `-` become `-`. */
  fileName: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
});

export const ValidateBody = t.Object({
  environment: t.Optional(Environment),
  version: t.Optional(t.Integer({ minimum: 1 })),
  data: t.Unknown({ description: 'Data JSON for the template' }),
  /** Also lay the document out and paginate it, without making a PDF. */
  layout: t.Optional(t.Boolean()),
});

export const Problem = t.Object({
  code: t.String(),
  message: t.String(),
  path: t.Optional(t.String()),
  stage: t.String(),
  details: t.Optional(t.Record(t.String(), t.Unknown())),
});

export const Validation = t.Object({
  /** True when the data passes every stage that ran. */
  ok: t.Boolean(),
  version: t.Integer(),
  errors: t.Array(Problem),
  warnings: t.Array(Problem),
  /** Pages, with `layout`. */
  pages: t.Optional(t.Integer()),
});

export const GenerateError = errors({
  DATA_INVALID: [422, 'The data does not match the template; every problem is listed.'],
  RENDER_FAILED: [422, 'The document could not be rendered with this data.'],
});
