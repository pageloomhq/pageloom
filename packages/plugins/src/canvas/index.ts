import type { BlockPlugin, ValidationIssue } from '@pageloom/engine';
import { issue, unsupported } from '../shared/issues';
import { type CanvasBlock, layout } from './layout';
import { canvasSchema } from './schema';

/** The most items of a canvas: pushing compares each with those above it. */
export const MAX_ITEMS = 2000;

export const canvas: BlockPlugin<CanvasBlock> = {
  apiVersion: 1,
  holdsChildren: 'items',
  type: 'canvas',
  version: 1,
  schema: canvasSchema,
  defaults: { height: 'page', children: [] },
  validate(block, { path }) {
    const issues: ValidationIssue[] = unsupported(block, ['style', 'styleWhen'], path);
    if (block.children.length > MAX_ITEMS) {
      const detail = `A canvas has at most ${MAX_ITEMS} items.`;
      issues.push(issue('render.unsupported', `${path}.children`, detail));
    }
    for (const [i, { frame }] of block.children.entries()) {
      // The PDF writer draws no transforms yet.
      if (frame.rotation) {
        issues.push(issue('render.unsupported', `${path}.children[${i}].frame.rotation`));
      }
    }
    return issues;
  },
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
