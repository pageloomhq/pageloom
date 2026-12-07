// A break to a new page, or only if less than a given room is left (docs/design/pagination.md).
import type { BuiltInBlock } from '@pageloom/core';
import type { BlockPlugin } from '@pageloom/engine';
import { pageBreakSchema } from './schema';

export type PageBreakBlock = Extract<BuiltInBlock, { t: 'pageBreak' }>;

export const pageBreak: BlockPlugin<PageBreakBlock> = {
  apiVersion: 1,
  type: 'pageBreak',
  version: 1,
  schema: pageBreakSchema,
  defaults: {},
  validate: () => [],
  dataPaths: () => [],
  measure: () => ({ min: 0, max: 0 }),
  // It has no height and shows nothing: it only asks, and the paginator carries the request out on
  // the next block, so that a break at the end makes no empty page.
  layout: (block, _ctx, width) => ({
    id: block.id,
    type: 'pageBreak',
    kind: 'atomic',
    x: 0,
    y: 0,
    width,
    height: 0,
    children: [],
    breaks: [],
    keep:
      block.ifLessThan === undefined
        ? { breakBefore: 'page' }
        : { breakBeforeIfLessThan: block.ifLessThan },
    source: { blockId: block.id, path: block.id },
  }),
  draw: () => {},
  tags: () => 'Artifact',
};
