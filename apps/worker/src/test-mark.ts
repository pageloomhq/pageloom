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

/** The template with the test mark over every page of every section. */
export function withTestMark(template: unknown): TemplateDocument {
  const document = template as TemplateDocument;
  const sections = document.sections.map((section, i) => {
    const { width, height } = paperOf(section.page);
    const across = Math.min(width, height) * 0.9;
    const size = round(Math.min(144, across / (TEXT.length * 0.72)));
    const tall = round(size * 1.4);
    const paragraph = {
      id: `${STYLE}-text-${i}`,
      t: 'paragraph',
      style: STYLE,
      runs: [{ r: 'text', text: TEXT, marks: { size } }],
      paragraph: { align: 'center' },
    } as Block;
    const item: PageItem = {
      frame: {
        x: round((width - across) / 2),
        y: round((height - tall) / 2),
        w: round(across),
        h: tall,
        rotation: ANGLE,
      },
      block: { id: `${STYLE}-${i}`, t: 'stack', children: [paragraph], opacity: OPACITY } as Block,
    };
    return { ...section, overlay: [...(section.overlay ?? []), item] };
  });
  return {
    ...document,
    styles: { ...document.styles, [STYLE]: { size: 12, color: '#808080', lineHeight: 1 } },
    sections,
  } as TemplateDocument;
}
