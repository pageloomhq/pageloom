// Labels with their values: side by side in two columns, or one line each (adr/0043).
import type { KeyValueItem, Run } from '@pageloom/core';
import {
  type LayoutBox,
  type LayoutContext,
  type MeasureContext,
  type Measurement,
  renderError,
} from '@pageloom/engine';
import { breaksBetween } from '../shared/divide';
import { textContent } from '../shared/runs';
import { itemsOf, type KeyValueBlock } from './data';

/** The room between a label's column and the values. */
export const GAP = 8;

const space: Run = { r: 'text', text: ' ' };
const joined = ({ label, value }: KeyValueItem) => [...label, space, ...value];

/** The narrowest and widest of what these runs need, taken together. */
function sizeOf(texts: readonly (readonly Run[])[], block: KeyValueBlock, ctx: MeasureContext) {
  let min = 0;
  let max = 0;
  for (const runs of texts) {
    const size = ctx.text.measure(textContent(runs, ctx.style, ctx, block.id));
    min = Math.max(min, size.min);
    max = Math.max(max, size.max);
  }
  return { min, max };
}

export function measure(block: KeyValueBlock, ctx: MeasureContext): Measurement {
  const items = itemsOf(block, ctx.values);
  if (items.length === 0) return { min: 0, max: 0 };
  if (block.layout === 'inline') return sizeOf(items.map(joined), block, ctx);
  const values = sizeOf(
    items.map((item) => item.value),
    block,
    ctx,
  );
  const labels =
    block.labelWidth === undefined
      ? sizeOf(
          items.map((item) => item.label),
          block,
          ctx,
        )
      : { min: block.labelWidth, max: block.labelWidth };
  return { min: labels.min + GAP + values.min, max: labels.max + GAP + values.max };
}

/** As wide as the longest label, up to half the width, but no narrower than its longest word. */
function labelColumn(
  block: KeyValueBlock,
  items: readonly KeyValueItem[],
  ctx: LayoutContext,
  width: number,
): number {
  if (block.labelWidth !== undefined) return block.labelWidth;
  const { min, max } = sizeOf(
    items.map((item) => item.label),
    block,
    ctx,
  );
  return Math.max(min, Math.min(max, (width - GAP) / 2));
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
  const set = (id: string, x: number, wide: number, runs: readonly Run[]): LayoutBox => {
    const { lines, height } = ctx.text.layout(textContent(runs, ctx.style, ctx, block.id), wide);
    return { ...box(id, x, 0, wide), kind: 'cell', height, lines };
  };

  const columns = block.layout === 'columns' && items.length > 0;
  const labels = columns ? labelColumn(block, items, ctx, width) : 0;
  const values = width - labels - GAP;
  if (columns && !(values > 0)) {
    throw renderError('render.unsupported', `${block.id}.labelWidth`, 'It leaves no room.');
  }
  // Right-to-left text reads its label first from the right.
  const rtl = ctx.style.direction === 'rtl';

  let y = 0;
  const rows = items.map((item, i) => {
    const id = `${block.id}.${i}`;
    const cells = columns
      ? [
          set(`${id}.label`, rtl ? width - labels : 0, labels, item.label),
          set(`${id}.value`, rtl ? 0 : labels + GAP, values, item.value),
        ]
      : [set(`${id}.line`, 0, width, joined(item))];
    const height = Math.max(0, ...cells.map((cell) => cell.height));
    const row = { ...box(id, 0, y, width), height, children: cells };
    y += height;
    return row;
  });

  return {
    ...box(block.id, 0, 0, width),
    height: y,
    children: rows,
    breaks: breaksBetween(rows, 0),
  };
}
