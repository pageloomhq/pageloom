// Fills columns from a queue of blocks: one column after another, each as high as `limit` allows,
// dividing a block between columns where it may (adr/0076).
import type { Block } from '@pageloom/core';
import {
  type BreakOpportunity,
  type LayoutBox,
  type LayoutContext,
  renderError,
} from '@pageloom/engine';

// Positions are sums of fractions, which need not add up exactly.
const SLACK = 0.001;

/** What waits to be set: a block not laid out yet, or the rest of a box that was divided. */
export type Item = { block: Block } | { box: LayoutBox };

/** Where the columns stand, in points from the left of the box. */
export interface Spec {
  widths: number[];
  lefts: number[];
  gap: number;
  /** Equal columns: a block may divide between them, since each holds it at one width. */
  equal: boolean;
}

export interface Filled {
  /** The boxes of each column, placed in the box. */
  children: LayoutBox[];
  /** As high as the highest column. */
  height: number;
  /** What no column had room for. */
  rest: Item[];
}

/** Lays blocks out at a width once for as long as the memo lives. */
export type Memo = Map<string, LayoutBox>;

export function boxOf(
  ctx: LayoutContext,
  item: Item,
  width: number,
  memo: Memo,
): LayoutBox | undefined {
  if ('box' in item) return Math.abs(item.box.width - width) <= SLACK ? item.box : undefined;
  const key = `${item.block.id}@${width}`;
  let box = memo.get(key);
  if (!box) {
    [box] = ctx.layoutChildren([item.block], width);
    memo.set(key, box as LayoutBox);
  }
  return box;
}

const startsColumn = (box: LayoutBox) => box.keep.breakBefore === 'column';
const endsColumn = (box: LayoutBox) => box.keep.breakAfter === 'column';

/** A box that moves whole: asked to, or holding rows or a total that a part of it would need again. */
const whole = ({ keep, repeat, breakFoot }: LayoutBox) =>
  keep.keepTogether === true ||
  keep.allowSplit === false ||
  repeat !== undefined ||
  breakFoot !== undefined;

/** Whether a break leaves the orphans above it and the widows below. */
function linesLeft({ lines = [], keep }: LayoutBox, at: number): boolean {
  const { orphans = 1, widows = 1 } = keep;
  if (lines.length === 0 || (orphans <= 1 && widows <= 1)) return true;
  const before = lines.filter((line) => line.y + line.height <= at + SLACK).length;
  return before >= orphans && lines.length - before >= widows;
}

/** The breaks inside a box where a column may end, if it may divide. */
export function insideBreaks(box: LayoutBox): BreakOpportunity[] {
  if (whole(box)) return [];
  return box.breaks.filter(
    (found) =>
      found.kind !== 'inside-row' &&
      found.at > SLACK &&
      found.at < box.height - SLACK &&
      linesLeft(box, found.at),
  );
}

/** The latest of the cheapest breaks of a box within a height. */
function cutWithin(box: LayoutBox, room: number): BreakOpportunity | undefined {
  let best: BreakOpportunity | undefined;
  for (const found of insideBreaks(box)) {
    if (found.at > room + SLACK) continue;
    if (!best || found.cost < best.cost || (found.cost === best.cost && found.at > best.at))
      best = found;
  }
  return best;
}

/**
 * Sets the queue in the columns, each up to `limit` high. With `soft`, a block too tall for an empty
 * column leaves the queue unfinished, where otherwise it is an error.
 */
export function fill(
  ctx: LayoutContext,
  spec: Spec,
  queue: readonly Item[],
  limit: number,
  memo: Memo,
  soft = false,
): Filled {
  const rest = [...queue];
  const children: LayoutBox[] = [];
  let height = 0;
  for (let column = 0; column < spec.widths.length && rest.length > 0; column++) {
    const width = spec.widths[column] as number;
    const placed: LayoutBox[] = [];
    // What each placed box was taken from, to put back one that keeps with the next.
    const from: Item[] = [];
    let divided = false;
    let y = 0;
    let shown = false;
    while (rest.length > 0) {
      const item = rest[0] as Item;
      const box = boxOf(ctx, item, width, memo);
      if (!box) break;
      if (placed.length > 0 && startsColumn(box)) break;
      const top = shown && box.height > 0 ? y + spec.gap : y;
      const room = limit - top;
      if (box.height <= room + SLACK) {
        placed.push({ ...box, x: spec.lefts[column] as number, y: top });
        from.push(item);
        rest.shift();
        y = top + box.height;
        shown ||= box.height > 0;
        if (endsColumn(box)) break;
        continue;
      }
      const cut = spec.equal ? cutWithin(box, room) : undefined;
      if (cut) {
        const [head, tail] = ctx.split(box, cut);
        placed.push({ ...head, x: spec.lefts[column] as number, y: top });
        rest[0] = { box: tail };
        divided = true;
        y = top + head.height;
        break;
      }
      if (placed.length === 0) {
        if (soft) return { children, height, rest };
        throw renderError('render.block_too_tall', box.id, 'It does not fit a column.');
      }
      break;
    }
    // A box that keeps with the next goes down with it, unless it stands alone.
    const last = placed.at(-1);
    if (rest.length > 0 && !divided && placed.length > 1 && last?.keep.keepWithNext) {
      placed.pop();
      rest.unshift(from.pop() as Item);
      y = placed.reduce((most, found) => Math.max(most, found.y + found.height), 0);
    }
    children.push(...placed);
    height = Math.max(height, y);
  }
  return { children, height, rest };
}

/** The columns as low as they may be: the least limit at which everything is set. */
export function balance(
  ctx: LayoutContext,
  spec: Spec,
  queue: readonly Item[],
  memo: Memo,
): Filled {
  const tall = fill(ctx, spec, queue, Number.MAX_SAFE_INTEGER, memo, true);
  if (tall.rest.length > 0 || spec.widths.length === 1) return tall;
  let low = 0;
  let high = tall.height;
  while (high - low > 0.05) {
    const middle = (low + high) / 2;
    if (fill(ctx, spec, queue, middle, memo, true).rest.length === 0) high = middle;
    else low = middle;
  }
  return fill(ctx, spec, queue, high, memo, true);
}
