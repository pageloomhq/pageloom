// Shared look of the starter templates (build item 4.12, adr/0163): one palette and type scale, so every
// starter reads as one family. Templates as code (4.16) replaces this with styles and layouts.
import { build, type Format, type Style, type TemplateDocument } from '@pageloom/core';

export interface Starter {
  /** Stable, lower case; also the address of the starter. */
  id: string;
  name: string;
  /** One sentence for the gallery. */
  description: string;
  category: 'Finance' | 'Sales' | 'Letters' | 'Certificates' | 'Shipping';
  tags: string[];
  template: TemplateDocument;
}

export const ink = '#1f2933';
export const muted = '#52606d';
export const accent = '#1d4ed8';
export const line = '#d9e2ec';
export const shade = '#f0f4f8';

export const fonts = [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }];

export const styles: Record<string, Style> = {
  body: { font: 'body', size: 10, lineHeight: 1.4, color: ink },
  small: { font: 'body', size: 8.5, lineHeight: 1.35, color: muted },
  label: { font: 'body', size: 8, lineHeight: 1.3, color: muted, bold: true, letterSpacing: 0.6 },
  title: { font: 'body', size: 24, lineHeight: 1.15, bold: true, color: ink },
  h2: { font: 'body', size: 13, lineHeight: 1.3, bold: true, color: ink, spaceBefore: 12 },
  strong: { font: 'body', size: 10, lineHeight: 1.4, bold: true, color: ink },
  total: { font: 'body', size: 13, lineHeight: 1.3, bold: true, color: accent },
};

export const solid = (color: string) => ({ kind: 'solid' as const, color });
export const rule = (color = line, width = 0.75) => ({ width, paint: solid(color) });

/** Money in the data's currency, written for the data's locale. */
export const money = (currency: string, locale: string): Format => ({
  type: 'currency',
  currency,
  locale,
});

export const p = build.paragraph;
export const f = build.field;
export const t = build.text;

/** A small upper-case label over a value. */
export const labelled = (label: string, ...value: Parameters<typeof p>[0][]) =>
  build.stack(
    [p(label.toUpperCase(), { style: 'label' }), ...value.map((v) => p(v, { style: 'body' }))],
    { gap: 2 },
  );

/** Page n of N, small and centred at the foot of every page. */
export const pageFooter = (prefix: string) => ({
  default: [
    p([`${prefix} · Page `, build.pageNumber(), ' of ', build.pageCount()], {
      style: 'small',
      paragraph: { align: 'center' as const },
    }),
  ],
});
