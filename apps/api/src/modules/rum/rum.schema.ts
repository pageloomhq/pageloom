import { t } from 'temenos';

/** The moments the studio measures (adr/0152): the web vitals, then the studio's own stages. */
export const RUM_METRICS = [
  'LCP',
  'INP',
  'CLS',
  'FCP',
  'TTFB',
  'studio.usable',
  'preview.first-page',
  'preview.page-render',
  'editor.keystroke',
] as const;

export const RumSample = t.Object({
  name: t.Union(RUM_METRICS.map((name) => t.Literal(name))),
  value: t.Number({ minimum: 0, maximum: 600_000 }),
  rating: t.Optional(
    t.Union([t.Literal('good'), t.Literal('needs-improvement'), t.Literal('poor')]),
  ),
  /** A route pattern such as `/templates/$templateId`, never a filled-in path. */
  route: t.String({ minLength: 1, maxLength: 100, pattern: '^/[A-Za-z0-9/$_-]*$' }),
});

export const RumBeacon = t.Object({
  release: t.String({ minLength: 1, maxLength: 40, pattern: '^[A-Za-z0-9._-]+$' }),
  device: t.Union([t.Literal('desktop'), t.Literal('tablet'), t.Literal('phone')]),
  samples: t.Array(RumSample, { minItems: 1, maxItems: 30 }),
});

export const RumAccepted = t.Object({ accepted: t.Integer() });
