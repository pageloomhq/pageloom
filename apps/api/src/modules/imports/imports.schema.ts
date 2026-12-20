import { errors, t } from 'temenos';
import { Problem } from '../generate/generate.schema';
import { TemplateDetail } from '../templates/templates.schema';

export const ImportBody = t.Object({
  name: t.String({ minLength: 1, maxLength: 200 }),
  /**
   * `pdfme`: a pdfme template (its `basePdf` may be a base64 PDF, or give `assetId`);
   * `html`: an HTML document (`{ html, css, page, ... }` or the HTML text);
   * `pdf-form`: a fillable PDF uploaded as an asset (`assetId`);
   * `bundle`: a Pageloom template bundle (`GET .../templates/:t/export`) as base64 in `source`.
   */
  format: t.Union([
    t.Literal('pdfme'),
    t.Literal('html'),
    t.Literal('pdf-form'),
    t.Literal('bundle'),
  ]),
  source: t.Optional(t.Unknown()),
  /** A PDF asset: pdfme's base PDF, or the fillable PDF. */
  assetId: t.Optional(t.String({ maxLength: 100 })),
});

export const ImportResult = t.Composite([
  TemplateDetail,
  t.Object({
    /** What was lost or approximated, and pictures and PDFs stored as assets. */
    report: t.Object({ warnings: t.Array(Problem), assets: t.Array(t.String()) }),
  }),
]);

export const ImportError = errors({
  IMPORT_FAILED: [422, 'The source could not be imported; every problem is listed.'],
});
