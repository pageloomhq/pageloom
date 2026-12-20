// The template kit (docs/specs/templates-as-code.md): helpers a layout writes with, made from a style, so
// the layout names tokens (`k.accent`, `style: 'title'`) and never raw values.
import { build, type Format, type Style, type TemplateDocument } from '@pageloom/core';
import type { TemplateStyle, TextLook } from './style';

export type { TemplateStyle, TextLook } from './style';

export type Category = 'Finance' | 'Sales' | 'Letters' | 'Certificates' | 'Shipping';

/** More sample data sets of a layout; the short one is the template's own `sampleData`. */
export interface Samples {
  /** Enough rows or text to run over a page. */
  long?: Record<string, unknown>;
  /** Names and text in a right-to-left script. */
  rtl?: Record<string, unknown>;
}

/** A document kind, written once and styled by any style. */
export interface Layout {
  /** Lower case; the starter's ID with the default style. */
  id: string;
  name: string;
  /** One sentence for the gallery. */
  description: string;
  category: Category;
  tags: string[];
  samples: Samples;
  /** The template, with its short sample data. */
  template(k: Kit): TemplateDocument;
}

const look = (font: string, color: string, text: TextLook): Style => ({
  font,
  size: text.size,
  lineHeight: text.lineHeight,
  color,
  ...(text.bold && { bold: true }),
  ...(text.letterSpacing !== undefined && { letterSpacing: text.letterSpacing }),
});

export const solid = (color: string) => ({ kind: 'solid' as const, color });

/** Money in the data's currency, written for the data's locale. */
export const money = (currency: string, locale: string): Format => ({
  type: 'currency',
  currency,
  locale,
});

export const p = build.paragraph;
export const f = build.field;
export const t = build.text;

export function kit(style: TemplateStyle) {
  const { color, type, space } = style;
  const styles: Record<string, Style> = {
    body: look('body', color.ink, type.body),
    small: look('body', color.muted, type.small),
    label: look('body', color.muted, type.label),
    title: look('body', color.ink, type.title),
    h2: { ...look('body', color.ink, type.h2), spaceBefore: 12 },
    strong: look('body', color.ink, type.strong),
    total: look('body', color.accent, type.total),
    display: look('body', color.accent, type.display),
  };
  const rule = (paint = color.line, width = style.rule) => ({ width, paint: solid(paint) });
  return {
    style,
    ...color,
    space,
    styles,
    fonts: [{ id: 'body', family: style.family, source: 'builtin' as const }],
    rule,
    solid,
    /** A small upper-case label over a value. */
    labelled: (label: string, ...value: Parameters<typeof p>[0][]) =>
      build.stack(
        [p(label.toUpperCase(), { style: 'label' }), ...value.map((v) => p(v, { style: 'body' }))],
        { gap: 2 },
      ),
    /** Page n of N, small and centred at the foot of every page. */
    pageFooter: (prefix: string) => ({
      default: [
        p([`${prefix} · Page `, build.pageNumber(), ' of ', build.pageCount()], {
          style: 'small',
          paragraph: { align: 'center' as const },
        }),
      ],
    }),
    /** The look of a note panel: shaded, or a line above. */
    panel: () =>
      style.panel === 'shade'
        ? {
            padding: { top: space.pad, right: space.pad, bottom: space.pad, left: space.pad },
            background: solid(color.shade),
            border: { top: rule() },
          }
        : {
            padding: { top: space.pad, right: 0, bottom: 0, left: 0 },
            border: { top: rule(color.ink) },
          },
  };
}

export type Kit = ReturnType<typeof kit>;
