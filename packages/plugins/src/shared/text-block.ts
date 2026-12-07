// What paragraphs and headings do alike: one run of text, which may divide between lines (adr/0061).
import type { BuiltInBlock, ParagraphFormat } from '@pageloom/core';
import {
  type BlockPlugin,
  type BreakOpportunity,
  type LayoutBox,
  type LineBox,
  type MeasureContext,
  renderError,
} from '@pageloom/engine';
import { unsupported } from './issues';
import { runPaths, textContent, textRequests } from './runs';

export type TextBlock = Extract<BuiltInBlock, { t: 'paragraph' | 'heading' }>;

// Paragraph settings that need item 1.3.
const NOT_YET: readonly (keyof ParagraphFormat)[] = ['list'];

// Positions are sums of fractions, which need not add up exactly.
const SLACK = 0.001;

/** Where a block of these lines may divide: below each line but the last. */
const breaksBetween = (lines: readonly LineBox[]): BreakOpportunity[] =>
  lines.slice(0, -1).map((line) => ({
    at: line.y + line.height,
    cost: 1,
    kind: 'between-lines',
  }));

/** Divides between two lines. The first part has no space after it, the second none before. */
function divide(box: LayoutBox, { at }: BreakOpportunity): [LayoutBox, LayoutBox] {
  const lines = box.lines ?? [];
  const count = lines.filter((line) => line.y + line.height <= at + SLACK).length;
  const last = lines[count - 1];
  const next = lines[count];
  if (!last || !next) throw renderError('render.block_too_tall', box.id, 'No line to divide at.');
  const head = lines.slice(0, count);
  const tail = lines.slice(count).map((line) => ({ ...line, y: line.y - next.y }));
  return [
    { ...box, height: last.y + last.height, lines: head, breaks: breaksBetween(head) },
    { ...box, height: box.height - next.y, lines: tail, breaks: breaksBetween(tail) },
  ];
}

function content(block: TextBlock, ctx: MeasureContext) {
  // What `validate` rejects is left out.
  const { list: _, ...format } = block.paragraph ?? {};
  const style = ctx.resolveStyle(format, ctx.style);
  return textContent(block.runs, style, ctx, block.id);
}

export const textBlock = {
  apiVersion: 1,
  version: 1,
  defaults: { runs: [] },
  validate: (block, { path }) => unsupported(block.paragraph ?? {}, NOT_YET, `${path}.paragraph`),
  dataPaths: (block) => runPaths(block.runs),
  resources: (block) => textRequests(block.runs, block.id),
  measure: (block, ctx) => ctx.text.measure(content(block, ctx)),
  layout(block, ctx, width) {
    const { lines, height } = ctx.text.layout(content(block, ctx), width);
    const split = ctx.switches.splitParagraphs === true;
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
      // Profile 1 never divides a text block.
      breaks: split ? breaksBetween(lines) : [],
      keep: {
        ...(split && { orphans: 2, widows: 2 }),
        ...(block.t === 'heading' &&
          ctx.switches.keepHeadingsWithNext === true && { keepWithNext: true }),
      },
      source: { blockId: block.id, path: block.id },
    };
  },
  fragment: (box, at) => divide(box, at),
  // The engine draws the lines.
  draw: () => {},
} satisfies Partial<BlockPlugin<TextBlock>>;
