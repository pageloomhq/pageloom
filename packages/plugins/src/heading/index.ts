import type { BlockPlugin } from '@pageloom/engine';
import { type TextBlock, textBlock } from '../shared/text-block';
import { headingSchema } from './schema';

export const heading: BlockPlugin<TextBlock> = {
  ...textBlock,
  type: 'heading',
  schema: headingSchema,
  tags: (block) => `H${block.level ?? 1}`,
};
