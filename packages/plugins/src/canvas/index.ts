import type { BlockPlugin } from '@pageloom/engine';
import { unsupported } from '../shared/issues';
import { type CanvasBlock, layout } from './layout';
import { canvasSchema } from './schema';

export const canvas: BlockPlugin<CanvasBlock> = {
  apiVersion: 1,
  holdsChildren: 'items',
  type: 'canvas',
  version: 1,
  schema: canvasSchema,
  defaults: { height: 'page', children: [] },
  // The engine checks the frames as written, before data hides any (adr/0044).
  validate: (block, { path }) => unsupported(block, ['style', 'styleWhen'], path),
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
