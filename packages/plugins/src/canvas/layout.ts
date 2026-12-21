// Items placed by their frames. A canvas is never divided between pages (adr/0044).
import type { BuiltInBlock } from '@pageloom/core';
import { type LayoutBox, type LayoutContext, renderError, type TextBeside } from '@pageloom/engine';
import { pushes } from './push';
import { turned } from './vertical';

export type CanvasBlock = Extract<BuiltInBlock, { t: 'canvas' }>;

// Heights are sums of fractions, which need not add up exactly.
const SLACK = 0.01;

/**
 * The lowest point a box or anything in it draws at. One of no height draws nothing, unless it is
 * a shape, as a line across has none.
 */
function reach(box: LayoutBox, top: number): number {
  if (box.rotation) {
    // A turned box, such as vertical text (adr/0227): the lowest of its turned corners.
    const { degrees, centre } = box.rotation;
    const angle = (degrees * Math.PI) / 180;
    const corners = [0, box.width].flatMap((x) => [0, box.height].map((y) => [x, y] as const));
    const lowest = corners.map(
      ([x, y]) => centre.y + (x - centre.x) * Math.sin(angle) + (y - centre.y) * Math.cos(angle),
    );
    return top + Math.max(...lowest);
  }
  const own = box.height > 0 || box.type === 'shape' ? top + box.height : Number.NEGATIVE_INFINITY;
  return box.children.reduce((most, child) => Math.max(most, reach(child, top + child.y)), own);
}

/** The room between text and an item it wraps around, in points (adr/0220). */
const WRAP_GAP = 8;

type Item = CanvasBlock['children'][number];

/**
 * What text in `item` wraps around: the first other item marked `textWrap` whose frame, with its
 * gap, overlaps the item's, at the side where more of it stands. Nothing for blocks other than
 * paragraphs and headings, or where the item leaves the text no room (adr/0220).
 */
function besideOf(item: Item, items: readonly Item[]): TextBeside | undefined {
  if (item.block.t !== 'paragraph' && item.block.t !== 'heading') return undefined;
  const { frame } = item;
  for (const other of items) {
    if (other === item || !other.textWrap) continue;
    const gap = other.textWrap.gap ?? WRAP_GAP;
    const around = other.frame;
    const left = around.x - gap;
    const right = around.x + around.w + gap;
    const top = around.y - gap;
    const bottom = around.y + around.h + gap;
    const overlaps =
      left < frame.x + frame.w && right > frame.x && top < frame.y + frame.h && bottom > frame.y;
    if (!overlaps) continue;
    const onLeft = around.x + around.w / 2 < frame.x + frame.w / 2;
    const width = onLeft ? right - frame.x : frame.x + frame.w - left;
    if (width <= 0 || width >= frame.w) return undefined;
    return { top: top - frame.y, height: bottom - top, width, side: onLeft ? 'left' : 'right' };
  }
  return undefined;
}

/**
 * Text poured through linked frames (adr/0225): each chain's first item lays out its paragraph or
 * heading in its frame; the lines its frame cannot hold are set again, at the next frame's width,
 * from the first one left out, and so on. The last frame holds the rest and may run on below, as
 * any frame does. A frame the text does not reach is empty. Boxes by the ID of each frame's block.
 */
function chains(items: readonly Item[], ctx: LayoutContext): Map<string, LayoutBox> {
  const byId = new Map(items.map((item) => [item.block.id, item]));
  const targets = new Set(items.flatMap((item) => (item.flowInto ? [item.flowInto] : [])));
  const boxes = new Map<string, LayoutBox>();
  for (const head of items) {
    if (!head.flowInto || targets.has(head.block.id)) continue;
    const frames: Item[] = [head];
    // Data may have hidden a frame: the chain ends before it.
    for (let next = byId.get(head.flowInto); next && !frames.includes(next); ) {
      frames.push(next);
      next = next.flowInto ? byId.get(next.flowInto) : undefined;
    }
    let from = 0;
    let done = false;
    for (const [k, item] of frames.entries()) {
      const { frame } = item;
      const beside = besideOf(item, items);
      if (done) {
        boxes.set(item.block.id, empty(item.block.id, frame.w));
        continue;
      }
      const [laid] = ctx.layoutChildren([head.block], frame.w, frame.h, beside, from || undefined);
      const box = { ...(laid as LayoutBox), id: item.block.id };
      const lines = box.lines ?? [];
      const fit = lines.filter((line) => line.y + line.height <= frame.h + SLACK).length;
      const last = k === frames.length - 1;
      if (last || fit === lines.length) {
        boxes.set(item.block.id, box);
        done = true;
        continue;
      }
      const held = lines.slice(0, fit);
      const bottom = held.at(-1);
      boxes.set(item.block.id, {
        ...box,
        lines: held,
        height: bottom ? bottom.y + bottom.height : 0,
        breaks: [],
      });
      from = (lines[fit] as (typeof lines)[number]).start;
    }
  }
  return boxes;
}

/** A frame of a chain that the text does not reach. */
const empty = (id: string, width: number): LayoutBox => ({
  id,
  type: 'paragraph',
  kind: 'block',
  x: 0,
  y: 0,
  width,
  height: 0,
  lines: [],
  children: [],
  breaks: [],
  keep: {},
  source: { blockId: id, path: id },
});

export function layout(block: CanvasBlock, ctx: LayoutContext, width: number): LayoutBox {
  const height = block.height === 'page' ? ctx.pageRoom : block.height;
  if (height === undefined) {
    const detail = 'Only a canvas in the body can be as high as the page.';
    throw renderError('render.unsupported', `${block.id}.height`, detail);
  }
  if (block.height === 'page' && !(height > 0)) {
    const detail = 'The header and footer leave the page no room.';
    throw renderError('render.block_too_tall', block.id, detail);
  }
  const flowed = chains(block.children, ctx);
  const made = block.children.map((item) => {
    const { frame, block: held, pushDown } = item;
    if (item.writingMode === 'vertical-rl') {
      // Set across at the frame's height, then turned into it (adr/0227); it never grows.
      const [across] = ctx.layoutChildren([held], frame.h, frame.w);
      const box = across as LayoutBox;
      if (box.height > frame.w + SLACK) {
        const detail = 'The vertical text needs more columns than its frame is wide.';
        throw renderError('render.block_too_tall', held.id, detail);
      }
      return { frame, pushDown: false, growth: 0, box: turned(box, frame) };
    }
    const beside = besideOf(item, block.children);
    const content =
      flowed.get(held.id) ?? (ctx.layoutChildren([held], frame.w, frame.h, beside)[0] as LayoutBox);
    // Content shorter than its frame stays at the top; taller content runs on below.
    const growth = Math.max(0, content.height - frame.h);
    return { frame, pushDown: pushDown === true, growth, box: content };
  });
  const shift = pushes(made);
  const children = made.map(({ frame, box }, i) => ({
    ...box,
    x: frame.x,
    y: frame.y + (shift[i] as number),
  }));
  for (const [i, child] of children.entries()) {
    // A frame may reach below the canvas while what it holds does not.
    if (reach(child, child.y) > height + SLACK) {
      const held = block.children[i]?.block.id ?? block.id;
      throw renderError('render.block_too_tall', held, 'It ends below its canvas.');
    }
  }
  return {
    id: block.id,
    type: 'canvas',
    kind: 'atomic',
    x: 0,
    y: 0,
    width,
    height,
    children,
    breaks: [],
    keep: { allowSplit: false },
    source: { blockId: block.id, path: block.id },
  };
}
