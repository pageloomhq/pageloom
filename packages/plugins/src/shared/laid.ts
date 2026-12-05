import type { Block } from '@pageloom/core';
import { GROUP_BOX_TYPE, type LayoutBox, type LayoutContext } from '@pageloom/engine';

/**
 * A child laid out at the width of its column. A column of no width holds nothing that shows, and
 * its block is not laid out: there is no room to set even its settings in.
 */
export function laidOut(ctx: LayoutContext, child: Block, width: number): LayoutBox {
  if (width > 0) {
    const [box] = ctx.layoutChildren([child], width);
    return box as LayoutBox;
  }
  return {
    id: child.id,
    type: GROUP_BOX_TYPE,
    kind: 'block',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    children: [],
    breaks: [],
    keep: {},
    source: { blockId: child.id, path: child.id },
  };
}
