// The mark on every page made with a test API key (adr/0141): "TEST" across the middle of each page,
// turned and faint, over the content so it cannot be hidden behind a picture. Placed here; the engine
// draws it, so a test PDF is otherwise the same as a live one.
import type { Block, PageItem, TemplateDocument } from '@pageloom/core';
import { presetSize } from '@pageloom/engine';

const STYLE = 'pageloom-test-mark';
const TEXT = 'TEST';
const ANGLE = -45;
const OPACITY = 0.18;

const round = (n: number) => Math.round(n * 100) / 100;

function paperOf(page: TemplateDocument['sections'][number]['page']) {
  const given = page?.size ?? 'A4';
  const size = typeof given === 'object' ? given : (presetSize(given) ?? presetSize('A4'));
  const { width = 595.28, height = 841.89 } = size ?? {};
  const landscape = page?.orientation === 'landscape';
  return landscape === width < height ? { width: height, height: width } : { width, height };
}

export interface Stamp {
  /** At most 100 characters. */
  text: string;
  /** 0.05 to 1; default 0.2. */
  opacity?: number;
  /** Degrees, -90 to 90; default -45. */
  angle?: number;
  /** Every page, or the first page of the document only. Default every page. */
  pages?: 'all' | 'first';
  /** `#rrggbb`; default grey. */
  color?: string;
}

/**
 * The template with a stamp across the middle of the pages (adr/0148): turned, faint, over the
 * content, sized to fit the page's shorter side.
 */
export function withStamp(
  template: unknown,
  stamp: Stamp,
  key = 'pageloom-stamp',
): TemplateDocument {
  const document = template as TemplateDocument;
  const text = stamp.text;
  const first = stamp.pages === 'first';
  const sections = document.sections.map((section, i) => {
    if (first && i > 0) return section;
    const { width, height } = paperOf(section.page);
    const across = Math.min(width, height) * 0.9;
    const size = round(Math.min(144, across / (Math.max(1, [...text].length) * 0.72)));
    const tall = round(size * 1.4);
    const paragraph = {
      id: `${key}-text-${i}`,
      t: 'paragraph',
      style: key,
      runs: [{ r: 'text', text, marks: { size } }],
      paragraph: { align: 'center' },
    } as Block;
    const item: PageItem = {
      frame: {
        x: round((width - across) / 2),
        y: round((height - tall) / 2),
        w: round(across),
        h: tall,
        rotation: stamp.angle ?? ANGLE,
      },
      block: {
        id: `${key}-${i}`,
        t: 'stack',
        children: [paragraph],
        opacity: stamp.opacity ?? 0.2,
      } as Block,
      ...(first && { pages: 'first' as const }),
    };
    return { ...section, overlay: [...(section.overlay ?? []), item] };
  });
  return {
    ...document,
    styles: {
      ...document.styles,
      [key]: { size: 12, color: stamp.color ?? '#808080', lineHeight: 1 },
    },
    sections,
  } as TemplateDocument;
}

/** The template with the test mark over every page of every section. */
export function withTestMark(template: unknown): TemplateDocument {
  return withStamp(template, { text: TEXT, opacity: OPACITY, angle: ANGLE }, STYLE);
}
