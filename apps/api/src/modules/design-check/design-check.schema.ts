import { t } from 'temenos';

const LintIssue = t.Object({
  code: t.String(),
  severity: t.String(),
  message: t.String(),
  path: t.Optional(t.String()),
});

const ratio = t.Number({ minimum: 1, maximum: 21 });

// The engine's DESIGN_RULES; a test checks they agree.
export const RULES = [
  'contrast',
  'text_size',
  'image_dpi',
  'off_page',
  'edge',
  'overlap',
  'fonts',
  'alt_text',
  'placeholder',
  'shrunk',
] as const;
const Rule = t.Union([
  t.Literal('contrast'),
  t.Literal('text_size'),
  t.Literal('image_dpi'),
  t.Literal('off_page'),
  t.Literal('edge'),
  t.Literal('overlap'),
  t.Literal('fonts'),
  t.Literal('alt_text'),
  t.Literal('placeholder'),
  t.Literal('shrunk'),
]);

/** A workspace's design check settings (adr/0161); what is left out takes the engine's defaults. */
export const DesignSettings = t.Object(
  {
    medium: t.Optional(
      t.Union([t.Literal('document'), t.Literal('print'), t.Literal('screen')], {
        description: 'What documents are for; by default `print` with a bleed, else `document`.',
      }),
    ),
    off: t.Optional(
      t.Array(Rule, {
        uniqueItems: true,
        description: 'Rules that are not run.',
      }),
    ),
    contrast: t.Optional(
      t.Object(
        { normal: t.Optional(ratio), large: t.Optional(ratio), error: t.Optional(ratio) },
        { additionalProperties: false },
      ),
    ),
    textSize: t.Optional(
      t.Object(
        { min: t.Optional(t.Number({ minimum: 1, maximum: 72 })) },
        { additionalProperties: false },
      ),
    ),
    imageDpi: t.Optional(
      t.Object(
        {
          warn: t.Optional(t.Number({ minimum: 1, maximum: 2400 })),
          strong: t.Optional(t.Number({ minimum: 1, maximum: 2400 })),
        },
        { additionalProperties: false },
      ),
    ),
    edge: t.Optional(
      t.Object(
        { distance: t.Optional(t.Number({ minimum: 0, maximum: 144, description: 'Points.' })) },
        { additionalProperties: false },
      ),
    ),
    fonts: t.Optional(
      t.Object(
        {
          families: t.Optional(t.Integer({ minimum: 1, maximum: 50 })),
          styles: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
        },
        { additionalProperties: false },
      ),
    ),
    shrunk: t.Optional(
      t.Object(
        { min: t.Optional(t.Number({ minimum: 0, maximum: 1 })) },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const DesignIssue = t.Object({
  code: t.String(),
  rule: t.String(),
  severity: t.Union([t.Literal('error'), t.Literal('warning')]),
  strong: t.Optional(t.Boolean()),
  blockId: t.Optional(t.String()),
  page: t.Optional(t.Integer({ description: 'Index of the page, from 0.' })),
  rect: t.Optional(
    t.Object({ x: t.Number(), y: t.Number(), width: t.Number(), height: t.Number() }),
  ),
  measured: t.Number(),
  threshold: t.Number(),
  message: t.String(),
  fix: t.String(),
});

const Problem = t.Object({
  code: t.String(),
  message: t.String(),
  path: t.Optional(t.String()),
  stage: t.String(),
});

export const DesignCheck = t.Object({
  /** No linter error, no design error, and the draft lays out with its sample data. */
  ok: t.Boolean(),
  lint: t.Array(LintIssue),
  design: t.Array(DesignIssue),
  /** Why the draft could not be laid out with its sample data; the design check then did not run. */
  errors: t.Array(Problem),
  pages: t.Optional(t.Integer()),
  settings: DesignSettings,
});
