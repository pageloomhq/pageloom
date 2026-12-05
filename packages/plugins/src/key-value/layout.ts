// Labels with their values: side by side in two columns, or one line each (adr/0043).
import type { KeyValueItem, Run } from '@pageloom/core';
import {
  firstStrong,
  type LayoutBox,
  type LayoutContext,
  type MeasureContext,
  type Measurement,
  type ResolvedStyle,
  renderError,
} from '@pageloom/engine';
import { breaksBetween } from '../shared/divide';
import { textContent } from '../shared/runs';
import { itemsOf, type KeyValueBlock } from './data';

/** The room between a label's column and the values. */
export const GAP = 8;
// Widths are sums of fractions, which need not add up exactly.
const SLACK = 0.01;

const space: Run = { r: 'text', text: ' ' };
const joined = ({ label, value }: KeyValueItem) => [...label, space, ...value];

/**
 * The style of a label or value. The list's own space and indents stand around the whole of it,
 * not around each item.
 */
function cellStyle({ spaceBefore, spaceAfter, indent, ...style }: ResolvedStyle): ResolvedStyle {
  return style;
}

/** The narrowest and widest of what these runs need, taken together. */
function sizeOf(texts: readonly (readonly Run[])[], block: KeyValueBlock, ctx: MeasureContext) {
  const style = cellStyle(ctx.style);
  let min = 0;
  let max = 0;
  for (const runs of texts) {
    const size = ctx.text.measure(textContent(runs, style, ctx, block.id));
    min = Math.max(min, size.min);
    max = Math.max(max, size.max);
  }
  return { min, max };
}

const labelsOf = (items: readonly KeyValueItem[]) => items.map((item) => item.label);
const valuesOf = (items: readonly KeyValueItem[]) => items.map((item) => item.value);

function indents({ id }: KeyValueBlock, { indent = {} }: ResolvedStyle) {
  const { start = 0, end = 0, firstLine = 0, hanging = 0 } = indent;
  if (firstLine || hanging) {
    const detail = 'A key-value list has no first line or hanging indent.';
    throw renderError('render.unsupported', `${id}.style.indent`, detail);
  }
  return { start, end };
}

export function measure(block: KeyValueBlock, ctx: MeasureContext): Measurement {
  const items = itemsOf(block, ctx.values);
  if (items.length === 0) return { min: 0, max: 0 };
  const { start, end } = indents(block, ctx.style);
  const around = start + end;
  if (block.layout === 'inline') {
    const { min, max } = sizeOf(items.map(joined), block, ctx);
    return { min: min + around, max: max + around };
  }
  const values = sizeOf(valuesOf(items), block, ctx);
  const labels =
    block.labelWidth === undefined
      ? sizeOf(labelsOf(items), block, ctx)
      : { min: block.labelWidth, max: block.labelWidth };
  return {
    min: labels.min + GAP + values.min + around,
    max: labels.max + GAP + values.max + around,
  };
}

/**
 * As wide as the longest label, if all then fits as it is. Otherwise no more than half the width,
 * and less if the values' longest word needs it, but never narrower than the labels' own.
 */
function labelColumn(
  block: KeyValueBlock,
  items: readonly KeyValueItem[],
  ctx: LayoutContext,
  width: number,
): number {
  if (block.labelWidth !== undefined) {
    if (width - block.labelWidth - GAP > 0) return block.labelWidth;
    throw renderError('render.unsupported', `${block.id}.labelWidth`, 'It leaves no room.');
  }
  const labels = sizeOf(labelsOf(items), block, ctx);
  const values = sizeOf(valuesOf(items), block, ctx);
  if (labels.max + GAP + values.max <= width + SLACK) return labels.max;
  const wanted = Math.min(labels.max, (width - GAP) / 2, width - GAP - values.min);
  const found = Math.max(labels.min, wanted);
  if (width - found - GAP > 0) return found;
  throw renderError('render.unsupported', block.id, 'Its labels and values do not fit.');
}

export function layout(block: KeyValueBlock, ctx: LayoutContext, width: number): LayoutBox {
  const items = itemsOf(block, ctx.values);
  const source = { blockId: block.id, path: block.id };
  const box = (id: string, x: number, y: number, wide: number): LayoutBox => ({
    id,
    type: 'keyValue',
    kind: 'block',
    x,
    y,
    width: wide,
    height: 0,
    children: [],
    breaks: [],
    keep: {},
    source,
  });
  if (items.length === 0) return box(block.id, 0, 0, width);

  const style = cellStyle(ctx.style);
  const set = (id: string, x: number, wide: number, runs: readonly Run[]): LayoutBox => {
    const { lines, height } = ctx.text.layout(textContent(runs, style, ctx, block.id), wide);
    return { ...box(id, x, 0, wide), kind: 'cell', height, lines };
  };

  // Right-to-left text reads its label first from the right. `auto` goes by the first label's
  // first letter.
  const written = items.map(({ label }) => label.map((run) => ('text' in run ? run.text : '')));
  const direction =
    ctx.style.direction === 'auto'
      ? firstStrong(written.map((runs) => runs.join('')).join('\n'))
      : ctx.style.direction;
  const rtl = direction === 'rtl';

  const { start, end } = indents(block, ctx.style);
  const inner = width - start - end;
  const left = rtl ? end : start;
  const columns = block.layout === 'columns';
  const labels = columns ? labelColumn(block, items, ctx, inner) : 0;
  const values = inner - labels - GAP;

  const { spaceBefore = 0, spaceAfter = 0 } = ctx.style;
  let y = spaceBefore;
  const rows = items.map((item, i) => {
    const id = `${block.id}.${i}`;
    const cells = columns
      ? [
          set(`${id}.label`, rtl ? inner - labels : 0, labels, item.label),
          set(`${id}.value`, rtl ? 0 : labels + GAP, values, item.value),
        ]
      : [set(`${id}.line`, 0, inner, joined(item))];
    const height = Math.max(0, ...cells.map((cell) => cell.height));
    const row = { ...box(id, left, y, inner), height, children: cells };
    y += height;
    return row;
  });

  return {
    ...box(block.id, 0, 0, width),
    height: y + spaceAfter,
    children: rows,
    breaks: breaksBetween(rows, 0),
  };
}
