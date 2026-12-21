import { t } from 'temenos';
import { PdfPassword } from '../generate/generate.schema';

/** One page of the new file (adr/0215). */
const EditPage = t.Object({
  /** Index into `files`. */
  file: t.Integer({ minimum: 0, maximum: 19 }),
  /** 1-based page number in that file. */
  page: t.Integer({ minimum: 1 }),
  /** Clockwise turn. */
  rotate: t.Optional(t.Union([t.Literal(0), t.Literal(90), t.Literal(180), t.Literal(270)])),
});

export const PdfEditBody = t.Object({
  /** PDF assets of this workspace, read in this order. */
  files: t.Array(t.String({ maxLength: 100 }), { minItems: 1, maxItems: 20 }),
  /** The pages of the new file, in order; every page of every file when left out. */
  pages: t.Optional(t.Array(EditPage, { minItems: 1, maxItems: 2000 })),
  password: t.Optional(PdfPassword),
  title: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  fileName: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
});
