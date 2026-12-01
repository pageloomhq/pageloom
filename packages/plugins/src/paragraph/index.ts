import type { BlockPlugin } from '@pageloom/engine';
import { unsupported } from '../shared/issues';
import { type TextBlock, textBlock } from '../shared/text-block';
import { paragraphSchema } from './schema';

export const paragraph: BlockPlugin<TextBlock> = {
  ...textBlock,
  type: 'paragraph',
  schema: paragraphSchema,
  // Only a heading has a level.
  validate: (block, ctx) => [
    ...textBlock.validate(block, ctx),
    ...unsupported(block, ['level'], ctx.path),
  ],
  tags: () => 'P',
};
