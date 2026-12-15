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
  const prefix = `${kind}-`;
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

/**
 * Sets the header and footer of the options into every section, over any the document's `@page`
 * margin boxes made; `null` removes them. A fixed height keeps that much room between the distance
 * and the body; an automatic one lets the engine push the body down when the content needs it.
 */
export function withRunning(
  template: TemplateDocument,
  resolved: ResolvedOptions,
  given: { header?: unknown; footer?: unknown },
  options: HtmlOptions,
  warnings: PrintWarning[],
): TemplateDocument {
  let styles = { ...(template.styles ?? {}) };
  let fonts = [...(template.fonts ?? [])];
  const sets: Partial<Record<Kind, HeaderFooterSet | null>> = {};
  const parts: Partial<Record<Kind, ResolvedHeaderFooter>> = {};
  for (const kind of ['header', 'footer'] as const) {
    if (given[kind] === undefined) continue;
    const part = resolved[kind];
    if (part === null) {
      sets[kind] = null;
      continue;
    }
    const converted = convert(part, kind, options, warnings);
    styles = { ...styles, ...converted.styles };
    for (const font of converted.fonts) {
      if (!fonts.some((known) => known.id === font.id)) fonts = [...fonts, font];
    }
    sets[kind] = { default: converted.blocks };
    parts[kind] = part;
  }

  const sections = template.sections.map((section) => {
    const { header: _header, footer: _footer, ...rest } = section;
    const page = { ...section.page };
    const margins = { ...page.margins };
    for (const kind of ['header', 'footer'] as const) {
      const part = parts[kind];
      if (!part) continue;
      const distance = part.distance ?? ENGINE_DISTANCE;
      if (part.distance !== undefined) {
        if (kind === 'header') page.headerDistance = part.distance;
        else page.footerDistance = part.distance;
      }
      // A fixed height is room kept for it, whatever its content needs.
      if (part.height !== 'auto') {
        const edge = kind === 'header' ? 'top' : 'bottom';
        margins[edge] = Math.max(margins[edge] ?? 0, distance + part.height);
      }
    }
    const header = sets.header === undefined ? section.header : sets.header;
    const footer = sets.footer === undefined ? section.footer : sets.footer;
    return {
      ...rest,
      page: { ...page, margins },
      ...(header && { header }),
      ...(footer && { footer }),
    } as typeof section;
  });
  return { ...template, styles, fonts, sections };
}
