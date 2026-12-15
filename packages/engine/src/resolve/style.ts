// Turns named styles and marks into the values text is set with. Only what the slice draws is
// accepted: anything else is reported rather than left out.
import type { Style, TemplateDocument } from '@pageloom/core';
import type { Color } from '@pageloom/display-list';
import type { ResolvedStyle } from '../contracts/text';
import { renderError } from '../render/error';

const SUPPORTED = new Set<string>([
  'font',
  'weight',
  'bold',
  'italic',
  'size',
  'color',
  'underline',
  'strike',
  'highlight',
  'script',
  'lineHeight',
  'letterSpacing',
  'align',
  'direction',
  'spaceBefore',
  'spaceAfter',
  'indent',
  'tabStops',
  'hyphenate',
  'lang',
  'fallback',
]);

function parseColor(value: string, path: string): Color {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (!hex) throw renderError('render.unsupported', path, `The colour "${value}".`);
  return [1, 2, 3].map((i) => Number.parseInt(hex[i] as string, 16) / 255) as Color;
}

// As many as word processors take. Every tab on a line looks through them.
const MAX_TAB_STOPS = 64;

// The longest tag BCP 47 asks implementations to accept.
const MAX_TAG = 35;

// Letters, digits and hyphens. Checked by code, as the tag comes from the template.
function isLanguageTag(tag: string): boolean {
  if (tag.length === 0 || tag.length > MAX_TAG) return false;
  return Array.from(tag).every(
    (char) =>
      char === '-' ||
      (char >= '0' && char <= '9') ||
      (char >= 'a' && char <= 'z') ||
      (char >= 'A' && char <= 'Z'),
  );
}

export function defaultStyle(template: TemplateDocument): ResolvedStyle {
  const font = template.fonts?.[0];
  if (!font) throw renderError('resource.font_missing', 'fonts', 'The template lists no font.');
  return {
    font: font.id,
    weight: 400,
    italic: false,
    size: 11,
    color: { kind: 'solid', color: [0, 0, 0] },
    lineHeight: 1,
    letterSpacing: 0,
    align: 'start',
    direction: 'ltr',
  };
}

/** Applies a style, or a named one, over a base. */
export function resolveStyle(
  template: TemplateDocument,
  style: string | Style | undefined,
  base: ResolvedStyle = defaultStyle(template),
): ResolvedStyle {
  if (style === undefined) return base;
  const path = typeof style === 'string' ? `styles.${style}` : 'style';
  const found =
    typeof style === 'string'
      ? Object.hasOwn(template.styles ?? {}, style)
        ? template.styles?.[style]
        : undefined
      : style;
  if (!found) throw renderError('render.unsupported', path, 'The style does not exist.');
  const unknown = Object.keys(found).find((key) => !SUPPORTED.has(key));
  if (unknown) throw renderError('render.unsupported', `${path}.${unknown}`);
  if (found.lang !== undefined && !isLanguageTag(found.lang)) {
    throw renderError('template.lang', `${path}.lang`);
  }
  if ((found.tabStops?.length ?? 0) > MAX_TAB_STOPS) {
    throw renderError(
      'render.unsupported',
      `${path}.tabStops`,
      `More than ${MAX_TAB_STOPS} tab stops.`,
    );
  }
  return {
    ...base,
    font: found.font ?? base.font,
    weight: found.weight ?? (found.bold === undefined ? base.weight : found.bold ? 700 : 400),
    italic: found.italic ?? base.italic,
    size: found.size ?? base.size,
    color: found.color
      ? { kind: 'solid', color: parseColor(found.color, `${path}.color`) }
      : base.color,
    lineHeight: found.lineHeight ?? base.lineHeight,
    letterSpacing: found.letterSpacing ?? base.letterSpacing,
    align: found.align ?? base.align,
    direction: found.direction ?? base.direction,
    ...(found.spaceBefore !== undefined && { spaceBefore: found.spaceBefore }),
    ...(found.spaceAfter !== undefined && { spaceAfter: found.spaceAfter }),
    ...(found.indent !== undefined && { indent: found.indent }),
    ...(found.tabStops !== undefined && { tabStops: found.tabStops }),
    ...(found.lang !== undefined && { lang: found.lang }),
    ...(found.hyphenate !== undefined && { hyphenate: found.hyphenate }),
    ...(found.fallback !== undefined && { fallback: found.fallback }),
    ...(found.underline !== undefined && { underline: found.underline }),
    ...(found.strike !== undefined && { strike: found.strike }),
    ...(found.highlight !== undefined && {
      highlight: { kind: 'solid', color: parseColor(found.highlight, `${path}.highlight`) },
    }),
    ...(found.script !== undefined && { script: found.script }),
  };
}
