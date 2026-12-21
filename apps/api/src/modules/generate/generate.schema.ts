import { errors, t } from 'temenos';
import { Environment } from '../templates/templates.schema';

/** Passwords and permissions for a file (adr/0122). Never stored or logged. */
export const PdfPassword = t.Object({
  /** Asked for when the file is opened; without it the file opens freely. */
  user: t.Optional(t.String({ maxLength: 128 })),
  /** Lifts every restriction. */
  owner: t.String({ minLength: 1, maxLength: 128 }),
  /** Allowed without the owner password; none: viewing only. */
  permissions: t.Optional(
    t.Array(
      t.Union([t.Literal('print'), t.Literal('copy'), t.Literal('modify'), t.Literal('annotate')]),
      { maxItems: 4 },
    ),
  ),
});

/** What is done to the finished file (adr/0148). Passwords are never stored or logged. */
export const PdfPost = t.Object({
  /** Kept with the PDF in the workspace's archive, when it is on (adr/0187): such as an invoice number. */
  archiveReference: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  password: t.Optional(PdfPassword),
  /** PDF assets whose pages come before the document's, copied as they are. */
  prepend: t.Optional(t.Array(t.String({ maxLength: 100 }), { maxItems: 20 })),
  /** PDF assets whose pages come after. */
  append: t.Optional(t.Array(t.String({ maxLength: 100 }), { maxItems: 20 })),
  /** The title a PDF reader shows; needed for `pdfUA`, which defaults it to `fileName`. */
  title: t.Optional(t.String({ minLength: 1, maxLength: 500 })),
  /** An archival PDF/A file (adr/0123). 2b carries no attachments; not with a password or prepend/append. */
  pdfA: t.Optional(t.Union([t.Literal('2b'), t.Literal('3b')])),
  /**
   * An accessible PDF/UA-1 file (adr/0174): tagged, with a title and the template's language (from
   * `language`, the data's `languageFrom` field or the template). Missing either is a 422, never billed.
   */
  pdfUA: t.Optional(t.Literal('1')),
  /**
   * An e-invoice (Factur-X, ZUGFeRD 2, XRechnung; adr/0175): the invoice's CII XML is attached and the
   * file is PDF/A-3b. The profile is the one the XML's guideline ID names unless given; both must agree.
   */
  invoice: t.Optional(
    t.Object({
      xml: t.String({ minLength: 1, maxLength: 2_000_000 }),
      profile: t.Optional(
        t.Union([
          t.Literal('MINIMUM'),
          t.Literal('BASIC WL'),
          t.Literal('BASIC'),
          t.Literal('EN 16931'),
          t.Literal('EXTENDED'),
          t.Literal('XRECHNUNG'),
        ]),
      ),
    }),
  ),
  /**
   * A PAdES signature (adr/0177), only on a direct generate: the key is used for this request and
   * kept nowhere, so jobs refuse it. The signer is checked before anything is rendered or charged.
   */
  signature: t.Optional(
    t.Object({
      /** The signer's certificate in PEM, optionally followed by its chain. */
      certificate: t.String({ minLength: 1, maxLength: 65_536 }),
      /** Its unencrypted private key in PEM (PKCS #8, PKCS #1 or SEC 1). Never logged. */
      privateKey: t.String({ minLength: 1, maxLength: 16_384, secret: true }),
      reason: t.Optional(t.String({ maxLength: 1024 })),
      location: t.Optional(t.String({ maxLength: 1024 })),
      /** An empty signature field to sign in (a signature block); else an invisible one is added. */
      field: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
      /** An RFC 3161 timestamp authority (https), asked through the SSRF-safe fetcher: PAdES B-T. */
      timestampUrl: t.Optional(t.String({ minLength: 1, maxLength: 2048 })),
    }),
  ),
  /** Text across the middle of the pages. */
  watermark: t.Optional(
    t.Object({
      text: t.String({ minLength: 1, maxLength: 100 }),
      opacity: t.Optional(t.Number({ minimum: 0.05, maximum: 1 })),
      angle: t.Optional(t.Number({ minimum: -90, maximum: 90 })),
      pages: t.Optional(t.Union([t.Literal('all'), t.Literal('first')])),
      color: t.Optional(t.String({ pattern: '^#[0-9a-fA-F]{6}$' })),
    }),
  ),
});

/** A BCP 47 tag, such as `de` or `pt-BR`: the language to show the template in (adr/0173). */
export const Language = t.String({
  minLength: 1,
  maxLength: 35,
  pattern: '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$',
  description: 'The language to show the template in, such as de or pt-BR (BCP 47).',
});

export const GenerateBody = t.Object({
  environment: t.Optional(Environment),
  version: t.Optional(t.Integer({ minimum: 1 })),
  /** The data the template is filled with; checked against its data schema from 3.4. */
  data: t.Unknown({ description: 'Data JSON for the template' }),
  /** The name the file is offered under; characters other than letters, digits, `.`, `_` and `-` become `-`. */
  fileName: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  pdf: t.Optional(PdfPost),
  /** The template's text in this language; else the language its `languageFrom` data field names. */
  language: t.Optional(Language),
  /** Redaction labels (adr/0216): text marked with one is a black bar, none of it written; `*` is every label. */
  redact: t.Optional(
    t.Array(t.String({ pattern: '^(\\*|[a-z0-9-]{1,40})$' }), { minItems: 1, maxItems: 20 }),
  ),
});

/** A Word file of the version filled with data (adr/0217): generation without the PDF options. */
export const DocxBody = t.Omit(GenerateBody, ['pdf']);

export const ValidateBody = t.Object({
  environment: t.Optional(Environment),
  version: t.Optional(t.Integer({ minimum: 1 })),
  data: t.Unknown({ description: 'Data JSON for the template' }),
  /** Also lay the document out and paginate it, without making a PDF. */
  layout: t.Optional(t.Boolean()),
  language: t.Optional(Language),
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
  OUTPUT_INVALID: [
    422,
    'A post-processing option cannot be used, such as a prepend that is not a PDF.',
  ],
  ARCHIVE_FAILED: [500, 'The PDF was made but could not be archived, so it was not sent.'],
  TIMESTAMP_FAILED: [502, 'The timestamp authority did not give a timestamp; nothing was charged.'],
});
