// A line across whatever holds it (adr/0042).
import type { BuiltInBlock } from '@pageloom/core';
import type { Paint } from '@pageloom/display-list';
import type { BlockPlugin } from '@pageloom/engine';
import { horizontalRuleSchema } from './schema';

export type RuleBlock = Extract<BuiltInBlock, { t: 'horizontalRule' | 'sectionBreak' }>;

/** How thick the line is, and the room above and below it where its style sets none. */
export const THICKNESS = 0.75;
export const SPACE = 4;

export interface RuleContent {
  color: Paint;
  /** From the top of the box to the middle of the line. */
  middle: number;
}

export const horizontalRule: BlockPlugin<RuleBlock, RuleContent> = {
  apiVersion: 1,
  type: 'horizontalRule',
  version: 1,
  schema: horizontalRuleSchema,
  defaults: {},
  validate: () => [],
  dataPaths: () => [],
  // It asks for no width of its own: it is as wide as what stands with it.
  measure: () => ({ min: 0, max: 0 }),
  layout(block, { style }, width) {
    const { color, spaceBefore = SPACE, spaceAfter = SPACE } = style;
    return {
      id: block.id,
      type: 'horizontalRule',
      kind: 'atomic',
      x: 0,
      y: 0,
      width,
      height: spaceBefore + THICKNESS + spaceAfter,
      content: { color, middle: spaceBefore + THICKNESS / 2 },
      children: [],
      breaks: [],
      keep: {},
      source: { blockId: block.id, path: block.id },
    };
  },
  draw({ content, width }, { origin, emit }) {
    if (!content || !(width > 0)) return;
    const y = origin.y + content.middle;
    emit({
      op: 'path',
      path: {
        segments: [
          ['M', origin.x, y],
          ['L', origin.x + width, y],
        ],
      },
      stroke: { paint: content.color, width: THICKNESS },
    });
  },
  // Decoration, which is not read out.
  tags: () => 'Artifact',
};
