// Turns named styles and marks into the values text is set with. Only what the slice draws is
// accepted: anything else is reported rather than left out.
import { isLanguageTag, type Style, type TemplateDocument } from '@pageloom/core';
import { type Color, parseColor } from '@pageloom/display-list';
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
  'redact',
  'lang',
  'fallback',
  'dropCap',
]);

function colorOf(value: string, path: string): Color {
  const found = parseColor(value);
  if (!found) throw renderError('render.unsupported', path, `The colour "${value}".`);
  return found;
}

// As many as word processors take. Every tab on a line looks through them.
const MAX_TAB_STOPS = 64;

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
    // The template's language is its text's, for shaping and hyphenation (adr/0173).
    ...(template.language !== undefined && { lang: template.language }),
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
      ? { kind: 'solid', color: colorOf(found.color, `${path}.color`) }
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
    ...(found.dropCap !== undefined && {
      dropCap: { lines: found.dropCap.lines, gap: found.dropCap.gap ?? 4 },
    }),
    ...(found.underline !== undefined && { underline: found.underline }),
    ...(found.strike !== undefined && { strike: found.strike }),
    ...(found.highlight !== undefined && {
      highlight: { kind: 'solid', color: colorOf(found.highlight, `${path}.highlight`) },
    }),
    ...(found.script !== undefined && { script: found.script }),
    // Only the labels a render asks for are left by now (redactTemplate).
    ...('redact' in found && found.redact !== undefined && { redacted: true }),
  };
}
