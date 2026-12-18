import { t } from 'temenos';
import { PdfPost, Problem } from '../generate/generate.schema';

/** An HTML document: the layout options of `@pageloom/print` (adr/0145). */
const HtmlDocument = t.Record(t.String(), t.Unknown(), {
  description:
    'html (required), css, baseUrl, page, header, footer, firstPage, evenPages, lastPage, pageNumbers, variables, toc, bookmarks, watermark, images, math, metadata, dataSchema',
});

export const HtmlRenderBody = t.Object({
  document: HtmlDocument,
  /** Fills `{{}}` placeholders, `{{#each}}` and `{{#if}}`; escaped unless `{{{ }}}`. */
  data: t.Optional(t.Unknown()),
  fileName: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  /** Password, prepend, append and watermark (adr/0148). */
  pdf: t.Optional(PdfPost),
});

export const HtmlValidateBody = t.Object({
  document: HtmlDocument,
  data: t.Optional(t.Unknown()),
  /** Also lay it out and count the pages, without making a PDF. */
  layout: t.Optional(t.Boolean()),
});

export const HtmlValidation = t.Object({
  ok: t.Boolean(),
  errors: t.Array(Problem),
  /** Skipped HTML and CSS features, missing values and layout notes. */
  warnings: t.Array(Problem),
  pages: t.Optional(t.Integer()),
});
