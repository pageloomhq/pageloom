import type { BlockPlugin } from '@pageloom/engine';
import { issue, unsupported } from '../shared/issues';
import { type CanvasBlock, layout } from './layout';
import { canvasSchema } from './schema';

/**
 * Linked frames as written (adr/0225): each names another item of the canvas holding an empty
 * paragraph, which no other item names; text comes from a paragraph or heading; no chain loops.
 */
function flowIssues(block: CanvasBlock, path: string) {
  const items = block.children;
  const byId = new Map(items.map((item) => [item.block.id, item]));
  return items.flatMap((item, i) => {
    const into = item.flowInto;
    if (into === undefined) return [];
    const at = `${path}.children[${i}].flowInto`;
    const target = byId.get(into);
    const wrong = (detail: string) => [issue('render.unsupported', at, detail)];
    if (!target || target === item) return wrong('It names no other item of the canvas.');
    if (target.block.t !== 'paragraph' || (target.block.runs ?? []).length > 0) {
      return wrong('The text continues only in an item holding an empty paragraph.');
    }
    if (item.block.t !== 'paragraph' && item.block.t !== 'heading') {
      return wrong('Only a paragraph or heading continues in another frame.');
    }
    if (items.some((other) => other !== item && other.flowInto === into)) {
      return wrong('Two items continue in the same frame.');
    }
    const seen = new Set([item.block.id]);
    for (let next: string | undefined = into; next; next = byId.get(next)?.flowInto) {
      if (seen.has(next)) return wrong('The frames are linked in a loop.');
      seen.add(next);
    }
    return [];
  });
}

/** Vertical text (adr/0227) holds a paragraph or heading, and is not part of linked frames. */
function verticalIssues(block: CanvasBlock, path: string) {
  const targets = new Set(block.children.flatMap((item) => item.flowInto ?? []));
  return block.children.flatMap((item, i) => {
    if (item.writingMode === undefined) return [];
    const at = `${path}.children[${i}].writingMode`;
    if (item.block.t !== 'paragraph' && item.block.t !== 'heading') {
      return [issue('render.unsupported', at, 'Only a paragraph or heading is set vertically.')];
    }
    if (item.flowInto !== undefined || targets.has(item.block.id)) {
      return [issue('render.unsupported', at, 'Vertical text does not continue in other frames.')];
    }
    return [];
  });
}

export const canvas: BlockPlugin<CanvasBlock> = {
  apiVersion: 1,
  holdsChildren: 'items',
  type: 'canvas',
  version: 1,
  schema: canvasSchema,
  defaults: { height: 'page', children: [] },
  // The engine checks the frames as written, before data hides any (adr/0044).
  validate: (block, { path }) => [
    ...unsupported(block, ['style', 'styleWhen'], path),
    ...flowIssues(block, path),
    ...verticalIssues(block, path),
  ],
  dataPaths: () => [],
  measure({ children }) {
    const reach = children.reduce((most, { frame }) => Math.max(most, frame.x + frame.w), 0);
    return { min: reach, max: reach };
  },
  layout,
  // Only its items draw.
  draw: () => {},
  tags: () => 'Div',
};
