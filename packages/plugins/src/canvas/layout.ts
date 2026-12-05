// Items placed by their frames. A canvas is never divided between pages (adr/0044).
import type { BuiltInBlock } from '@pageloom/core';
import { type LayoutBox, type LayoutContext, renderError } from '@pageloom/engine';
import { pushes } from './push';

export type CanvasBlock = Extract<BuiltInBlock, { t: 'canvas' }>;

// Heights are sums of fractions, which need not add up exactly.
const SLACK = 0.01;

export function layout(block: CanvasBlock, ctx: LayoutContext, width: number): LayoutBox {
  const height = block.height === 'page' ? ctx.pageRoom : block.height;
  if (height === undefined) {
    const detail = 'Only a canvas in the body can be as high as the page.';
    throw renderError('render.unsupported', `${block.id}.height`, detail);
  }
  const made = block.children.map(({ frame, block: held, pushDown }) => {
    const [box] = ctx.layoutChildren([held], frame.w, frame.h);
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
    // A frame may reach below the canvas while what it holds does not. A shape draws at any
    // height, as a line across has none.
    const draws = child.height > 0 || child.type === 'shape';
    if (draws && child.y + child.height > height + SLACK) {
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
