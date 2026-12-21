// Items placed by their frames. A canvas is never divided between pages (adr/0044).
import type { BuiltInBlock } from '@pageloom/core';
import { type LayoutBox, type LayoutContext, renderError, type TextBeside } from '@pageloom/engine';
import { pushes } from './push';

export type CanvasBlock = Extract<BuiltInBlock, { t: 'canvas' }>;

// Heights are sums of fractions, which need not add up exactly.
const SLACK = 0.01;

/**
 * The lowest point a box or anything in it draws at. One of no height draws nothing, unless it is
 * a shape, as a line across has none.
 */
function reach(box: LayoutBox, top: number): number {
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
  const made = block.children.map((item) => {
    const { frame, block: held, pushDown } = item;
    const beside = besideOf(item, block.children);
    const [box] = ctx.layoutChildren([held], frame.w, frame.h, beside);
    const content = box as LayoutBox;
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
