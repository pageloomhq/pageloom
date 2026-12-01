// What paragraphs and headings do alike: one run of text that is never split between pages.
import type { BuiltInBlock, ParagraphFormat } from '@pageloom/core';
import type { BlockPlugin, MeasureContext } from '@pageloom/engine';
import { unsupported } from './issues';
import { textContent, textRequests } from './runs';

export type TextBlock = Extract<BuiltInBlock, { t: 'paragraph' | 'heading' }>;

// Paragraph settings that need item 1.2 or 1.3.
const NOT_YET: readonly (keyof ParagraphFormat)[] = [
  'spaceBefore',
  'spaceAfter',
  'indent',
  'tabStops',
  'list',
];

function content(block: TextBlock, ctx: MeasureContext) {
  const { align, direction, lineHeight } = block.paragraph ?? {};
  const style = ctx.resolveStyle(
    {
      ...(align && { align }),
      ...(direction && { direction }),
      ...(lineHeight !== undefined && { lineHeight }),
    },
    ctx.style,
  );
  return textContent(block.runs, style, ctx, block.id);
}

export const textBlock = {
  apiVersion: 1,
  version: 1,
  defaults: { runs: [] },
  validate: (block, { path }) => unsupported(block.paragraph ?? {}, NOT_YET, `${path}.paragraph`),
  dataPaths: (block) => block.runs.flatMap((run) => (run.r === 'field' ? [run.path] : [])),
  resources: (block) => textRequests(block.runs, block.id),
  measure: (block, ctx) => ctx.text.measure(content(block, ctx)),
  layout(block, ctx, width) {
    const { lines, height } = ctx.text.layout(content(block, ctx), width);
    return {
      id: block.id,
      type: block.t,
      kind: 'block',
      x: 0,
      y: 0,
      width,
      height,
      lines,
      children: [],
      // Splitting between lines, with orphans and widows, is item 2.2.
      breaks: [],
      keep: {},
      source: { blockId: block.id, path: block.id },
    };
  },
  // The engine draws the lines.
  draw: () => {},
} satisfies Partial<BlockPlugin<TextBlock>>;
