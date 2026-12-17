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

export const GenerateError = errors({
  RENDER_FAILED: [422, 'The document could not be rendered with this data.'],
});
