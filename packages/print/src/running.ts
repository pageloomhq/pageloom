// Header and footer HTML (spec, section 4): each converted on its own, so CSS is scoped both ways, then
// set into every section of the body's template. No layout here: the engine places them.
import type { Block, HeaderFooterSet, Style, TemplateDocument } from '@pageloom/core';
import { type HtmlOptions, htmlToTemplate } from '@pageloom/html';
import type { PrintWarning } from './errors';
import type { ResolvedHeaderFooter, ResolvedOptions } from './options';

/** Puppeteer's look: no margins, 9 pt in the body font. A header's own CSS comes after it. */
const DEFAULT_CSS = 'html, body { margin: 0; padding: 0 } body { font-size: 9pt }';
/** Where the engine sets a header or footer that names no distance (adr/0062). */
export const ENGINE_DISTANCE = 36;

type Kind = 'header' | 'footer';
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A copy with every ID, style name and link to an ID given the prefix, so none meets the body's. */
function prefixed(value: Json, prefix: string, key?: string): Json {
  if (typeof value === 'string') {
    if (key === 'id' || key === 'style') return `${prefix}${value}`;
    if (key === 'link' && value.startsWith('#')) return `#${prefix}${value.slice(1)}`;
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => prefixed(item, prefix));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [name, prefixed(item, prefix, name)]),
  );
}

interface Part {
  blocks: Block[];
  styles: Record<string, Style>;
  fonts: NonNullable<TemplateDocument['fonts']>;
}

function convert(
  part: ResolvedHeaderFooter,
  kind: Kind,
  prefix: string,
  options: HtmlOptions,
  warnings: PrintWarning[],
): Part {
  const { template, unsupported } = htmlToTemplate(part.html, {
    ...options,
    css: [DEFAULT_CSS, ...(part.css !== undefined ? [part.css] : [])],
  });
  for (const item of unsupported) {
    warnings.push({ code: 'html.unsupported', message: `${kind}: ${item} is not supported.` });
  }
  const body = template.sections[0]?.body ?? [];
  const styles = Object.fromEntries(
    Object.entries(template.styles ?? {}).map(([name, style]) => [`${prefix}${name}`, style]),
  );
  return {
    blocks: prefixed(body as unknown as Json, prefix) as unknown as Block[],
    styles,
    fonts: template.fonts ?? [],
  };
}

/** Which pages a variant is for, its key in the template's set, and its option. */
const VARIANTS = [
  ['first', 'firstPage'],
  ['even', 'evenPages'],
  ['last', 'lastPage'],
] as const;

/**
 * Sets the headers and footers of the options into every section, over any the document's `@page`
 * margin boxes made, with the first, even and last page variants (adr/0092, 0093); `null` removes one
 * there. A fixed height keeps that much room between the distance and the body; an automatic one lets
 * the engine push the body down when the content needs it. One distance holds for all variants.
 */
export function withRunning(
  template: TemplateDocument,
  resolved: ResolvedOptions,
  given: {
    header?: unknown;
    footer?: unknown;
    firstPage?: unknown;
    evenPages?: unknown;
    lastPage?: unknown;
  },
  options: HtmlOptions,
  warnings: PrintWarning[],
): TemplateDocument {
  let styles = { ...(template.styles ?? {}) };
  let fonts = [...(template.fonts ?? [])];
  const blocksOf = (part: ResolvedHeaderFooter, kind: Kind, prefix: string) => {
    const converted = convert(part, kind, prefix, options, warnings);
    styles = { ...styles, ...converted.styles };
    for (const font of converted.fonts) {
      if (!fonts.some((known) => known.id === font.id)) fonts = [...fonts, font];
    }
    return converted.blocks;
  };

  // What the options set: the default (or null), and each variant they name.
  const sets: Partial<
    Record<Kind, { default?: Block[] | null } & Omit<HeaderFooterSet, 'default'>>
  > = {};
  const parts: Partial<Record<Kind, ResolvedHeaderFooter[]>> = {};
  for (const kind of ['header', 'footer'] as const) {
    const set: NonNullable<(typeof sets)[Kind]> = {};
    const found: ResolvedHeaderFooter[] = [];
    if (given[kind] !== undefined) {
      const part = resolved[kind];
      set.default = part === null ? null : blocksOf(part, kind, `${kind}-`);
      if (part) found.push(part);
    }
    for (const [key, option] of VARIANTS) {
      const variant = resolved[option]?.[kind];
      if (variant === undefined) continue;
      set[key] = variant === null ? null : blocksOf(variant, kind, `${kind}-${key}-`);
      if (variant) found.push(variant);
    }
    if (Object.keys(set).length > 0) sets[kind] = set;
    parts[kind] = found;
    const distances = new Set(found.map((part) => part.distance ?? ENGINE_DISTANCE));
    if (distances.size > 1) {
      warnings.push({
        code: 'print.variant_distance',
        message: `The ${kind} variants ask for different distances; the first one given is used.`,
      });
    }
  }

  const sections = template.sections.map((section) => {
    const { header: _header, footer: _footer, ...rest } = section;
    const page = { ...section.page };
    const margins = { ...page.margins };
    const result: Partial<Record<Kind, HeaderFooterSet>> = {};
    for (const kind of ['header', 'footer'] as const) {
      const found = parts[kind] ?? [];
      const distance = found.find((part) => part.distance !== undefined)?.distance;
      if (distance !== undefined) {
        if (kind === 'header') page.headerDistance = distance;
        else page.footerDistance = distance;
      }
      // A fixed height is room kept for it, whatever its content needs.
      for (const part of found) {
        if (part.height === 'auto') continue;
        const edge = kind === 'header' ? 'top' : 'bottom';
        margins[edge] = Math.max(margins[edge] ?? 0, (distance ?? ENGINE_DISTANCE) + part.height);
      }
      const set = sets[kind];
      const own = section[kind];
      // The options' default replaces the document's whole set; variants replace only their pages.
      const base: HeaderFooterSet =
        set?.default === undefined
          ? { ...(own ?? {}) }
          : set.default === null
            ? {}
            : { default: set.default };
      for (const [key] of VARIANTS) {
        if (set?.[key] !== undefined) base[key] = set[key];
      }
      if (Object.keys(base).length > 0) result[kind] = base;
    }
    return {
      ...rest,
      page: { ...page, margins },
      ...(result.header && { header: result.header }),
      ...(result.footer && { footer: result.footer }),
    } as typeof section;
  });
  return { ...template, styles, fonts, sections };
}
