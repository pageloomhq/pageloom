// Code blocks (adr/0182): code from the template or the data, highlighted, on a shaded box, with
// optional line numbers. Lines keep their spaces and divide between pages like a paragraph's.
import type { BuiltInBlock, Marks, Run } from '@pageloom/core';
import {
  type BlockPlugin,
  type BreakOpportunity,
  type LayoutBox,
  type LineBox,
  type MeasureContext,
  RenderError,
  renderError,
  type ValueReader,
} from '@pageloom/engine';
import { Type } from '@sinclair/typebox';
import { issue } from '../shared/issues';
import { textContent } from '../shared/runs';
import { highlight, type TokenKind } from './highlight';

export type CodeBlock = Extract<BuiltInBlock, { t: 'code' }>;

/** Room between the shading and the code. */
export const PADDING = 6;
const MOST_CHARACTERS = 200_000;
const TAB = '    ';
const NBSP = '\u00a0';
const SHADE = { kind: 'solid' as const, color: [0.96, 0.96, 0.97] as [number, number, number] };
const COLOURS: Record<TokenKind, string> = {
  plain: '#1f2937',
  keyword: '#7c3aed',
  string: '#047857',
  comment: '#6b7280',
  number: '#b45309',
  tag: '#1d4ed8',
};

export const codeSchema = Type.Object({}, { additionalProperties: true });

function codeOf(block: CodeBlock, values: ValueReader): string {
  if (block.binding === undefined) return block.code ?? '';
  try {
    return values.text(block.binding);
  } catch (error) {
    if (error instanceof RenderError && error.errors[0]?.code === 'data.required') return '';
    throw error;
  }
}

/** The code as runs: tabs as four spaces, each token in its colour, numbers before the lines. */
export function codeRuns(block: CodeBlock, code: string): Run[] {
  // Spaces that start a line are its indent, which the text engine would drop: they become
  // no-break spaces, as wide in every font. Spaces inside a line stay places to wrap.
  const text = code
    .replaceAll('\r\n', '\n')
    .replaceAll('\t', TAB)
    .split('\n')
    .map((line) => {
      let indent = 0;
      while (line[indent] === ' ') indent++;
      return NBSP.repeat(indent) + line.slice(indent);
    })
    .join('\n');
  const font = block.font === undefined ? {} : { font: block.font };
  const run = (value: string, marks: Marks): Run => ({
    r: 'text',
    text: value,
    marks: { ...font, ...marks },
  });
  const runs: Run[] = [];
  const lineCount = text.split('\n').length;
  const digits = String(lineCount).length;
  const number = (n: number) =>
    run(`${String(n).padStart(digits, NBSP)}${NBSP}${NBSP}`, { color: COLOURS.comment });
  if (block.lineNumbers) runs.push(number(1));
  let line = 1;
  for (const token of highlight(text, block.language)) {
    const parts = token.text.split('\n');
    parts.forEach((part, i) => {
      if (i > 0) {
        runs.push(run('\n', {}));
        line++;
        if (block.lineNumbers) runs.push(number(line));
      }
      if (part === '') return;
      runs.push(
        run(part, {
          color: COLOURS[token.kind],
          ...(token.kind === 'comment' && { italic: true }),
        }),
      );
    });
  }
  return runs;
}

function content(block: CodeBlock, ctx: MeasureContext) {
  const style = { ...ctx.style, size: ctx.style.size * 0.9 };
  const code = codeOf(block, ctx.values);
  // An empty block keeps one empty line.
  const runs = code === '' ? [{ r: 'text' as const, text: ' ' }] : codeRuns(block, code);
  return textContent(runs, style, ctx, block.id);
}

const breaksBetween = (lines: readonly LineBox[]): BreakOpportunity[] =>
  lines.slice(0, -1).map((line) => ({ at: line.y + line.height, cost: 1, kind: 'between-lines' }));

/** Lines moved inside the padding. */
const padded = (lines: LineBox[], top: number): LineBox[] =>
  lines.map((line) => ({
    ...line,
    y: line.y + top,
    runs: line.runs.map((run) => ({ ...run, x: run.x.map((x) => x + PADDING) })),
  }));

export const code: BlockPlugin<CodeBlock> = {
  apiVersion: 1,
  type: 'code',
  version: 1,
  schema: codeSchema,
  defaults: { code: '' },
  validate(block, { path }) {
    const found = [];
    if (block.code !== undefined && block.binding !== undefined) {
      found.push(
        issue('render.code', `${path}.binding`, 'Give the code or a data path, not both.'),
      );
    }
    if ((block.code?.length ?? 0) > MOST_CHARACTERS) {
      found.push(issue('render.code', `${path}.code`, `At most ${MOST_CHARACTERS} characters.`));
    }
    return found;
  },
  dataPaths: (block) => (block.binding === undefined ? [] : [block.binding]),
  resources(block, _data, values) {
    const text = codeOf(block, values);
    if (text.length > MOST_CHARACTERS) {
      throw renderError('render.code', block.id, `At most ${MOST_CHARACTERS} characters.`);
    }
    // The line numbers' digits and spaces are set in the same font; comments in its italic.
    const font = block.font === undefined ? {} : { font: block.font };
    const comments = highlight(text, block.language)
      .filter((token) => token.kind === 'comment')
      .map((token) => token.text)
      .join(' ');
    return [
      { kind: 'text', text: `${text} 0123456789`, style: font },
      // The box's own lines (its breaks) are measured in the default font: it is loaded too.
      ...(block.font === undefined ? [] : [{ kind: 'text' as const, text: ' ', style: {} }]),
      ...(comments
        ? [{ kind: 'text' as const, text: comments, style: { ...font, italic: true } }]
        : []),
    ];
  },
  measure(block, ctx) {
    const { min, max } = ctx.text.measure(content(block, ctx));
    return { min: min + 2 * PADDING, max: max + 2 * PADDING };
  },
  layout(block, ctx, width) {
    const { lines, height } = ctx.text.layout(
      content(block, ctx),
      Math.max(1, width - 2 * PADDING),
    );
    const inside = padded(lines, PADDING);
    return {
      id: block.id,
      type: block.t,
      kind: 'block',
      x: 0,
      y: 0,
      width,
      height: height + 2 * PADDING,
      lines: inside,
      children: [],
      breaks: breaksBetween(inside),
      keep: { orphans: 2, widows: 2 },
      source: { blockId: block.id, path: block.id },
    };
  },
  // Each part keeps its shading and padding.
  fragment(box: LayoutBox, { at }: BreakOpportunity): [LayoutBox, LayoutBox] {
    const lines = box.lines ?? [];
    const count = lines.filter((line) => line.y + line.height <= at + 0.001).length;
    const last = lines[count - 1];
    const next = lines[count];
    if (!last || !next) throw renderError('render.block_too_tall', box.id, 'No line to divide at.');
    const head = lines.slice(0, count);
    const tail = lines.slice(count).map((line) => ({ ...line, y: line.y - next.y + PADDING }));
    const tailLast = tail[tail.length - 1] as LineBox;
    return [
      { ...box, height: last.y + last.height + PADDING, lines: head, breaks: breaksBetween(head) },
      {
        ...box,
        height: tailLast.y + tailLast.height + PADDING,
        lines: tail,
        breaks: breaksBetween(tail),
      },
    ];
  },
  draw({ width, height }, { origin, emit }) {
    const { x, y } = origin;
    emit({
      op: 'path',
      path: {
        segments: [
          ['M', x, y],
          ['L', x + width, y],
          ['L', x + width, y + height],
          ['L', x, y + height],
          ['Z'],
        ],
      },
      fill: SHADE,
    });
  },
  // The shading is decoration; the engine draws the lines as the block's text.
  tags: () => 'P',
  decorative: true,
};
