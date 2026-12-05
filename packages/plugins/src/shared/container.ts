// What `stack`, `row` and `grid` do alike: their padding, background and border.
import type { Box, BuiltInBlock, Paint, Stroke } from '@pageloom/core';
import type { Color } from '@pageloom/display-list';
import {
  type DrawContext,
  type LayoutBox,
  renderError,
  type ValidationIssue,
} from '@pageloom/engine';
import { issue, unsupported } from './issues';

export type ContainerBlock = Extract<BuiltInBlock, { t: 'stack' | 'row' | 'grid' }>;

export const NO_PADDING: Box = { top: 0, right: 0, bottom: 0, left: 0 };

/** What a container's box is drawn from. */
export interface Decoration {
  padding: Box;
  background?: Paint;
  border?: Partial<Record<'top' | 'right' | 'bottom' | 'left', Stroke>>;
}

export const decorationOf = ({ padding, background, border }: ContainerBlock): Decoration => ({
  padding: padding ?? NO_PADDING,
  ...(background && { background }),
  ...(border && { border }),
});

/** The width inside a container's padding. */
export function innerWidth({ id, padding = NO_PADDING }: ContainerBlock, width: number): number {
  const inner = width - padding.left - padding.right;
  if (!(inner > 0)) throw renderError('render.unsupported', `${id}.padding`, 'It leaves no room.');
  return inner;
}

/** Issues with what any container may carry; `others` are the settings this one does not take. */
export function containerIssues(
  block: ContainerBlock,
  path: string,
  others: readonly string[],
): ValidationIssue[] {
  // A style on a container would not reach the blocks inside it, so it is not taken silently.
  const issues = unsupported(block, [...others, 'style', 'styleWhen'], path);
  if (block.background && block.background.kind !== 'solid') {
    issues.push(issue('render.unsupported', `${path}.background`, 'Only solid colours.'));
  }
  for (const [side, stroke] of Object.entries(block.border ?? {})) {
    issues.push(...strokeIssues(stroke, `${path}.border.${side}`));
  }
  return issues;
}

/** Issues with a line that is drawn. */
export function strokeIssues({ paint, dash = [] }: Stroke, path: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (paint.kind !== 'solid') {
    issues.push(issue('render.unsupported', path, 'Only solid colours.'));
  }
  if (dash.some((length) => length < 0) || (dash.length > 0 && !dash.some((l) => l > 0))) {
    const detail = 'A dash needs a length above zero, and none below.';
    issues.push(issue('render.unsupported', `${path}.dash`, detail));
  }
  return issues;
}

/** `#rrggbb`, which the template's schema has checked, as parts from 0 to 1. */
const colour = (value: string): Color =>
  [1, 3, 5].map((at) => Number.parseInt(value.slice(at, at + 2), 16) / 255) as Color;

export const solid = (paint: Paint) => {
  // Other paints are refused when the block is checked.
  const value = paint.kind === 'solid' ? paint.color : '#000000';
  return { kind: 'solid' as const, color: colour(value) };
};

export const drawnStroke = ({ paint, width, dash, cap, join }: Stroke) => ({
  paint: solid(paint),
  width,
  ...(dash && { dash }),
  ...(cap && { cap }),
  ...(join && { join }),
});

/** The background, then each side of the border, drawn just inside the box. */
export function drawDecoration(
  { content, width, height }: LayoutBox<Decoration>,
  { origin, emit }: DrawContext,
): void {
  if (!content) return;
  const { x, y } = origin;
  const { background, border = {} } = content;
  if (background) {
    emit({
      op: 'path',
      path: {
        segments: [
          ['M', x, y],
          ['L', x + width, y],
          ['L', x + width, y + height],
          ['L', x, y + height],
          ['Z'],
        ],
      },
      fill: solid(background),
    });
  }
  const sides = {
    top: (inset: number) => [x, y + inset, x + width, y + inset],
    right: (inset: number) => [x + width - inset, y, x + width - inset, y + height],
    bottom: (inset: number) => [x, y + height - inset, x + width, y + height - inset],
    left: (inset: number) => [x + inset, y, x + inset, y + height],
  };
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const stroke = border[side];
    // Across the box it runs along; a wider one would be painted outside it.
    const room = side === 'top' || side === 'bottom' ? height : width;
    if (!stroke || !(stroke.width > 0) || stroke.width > room) continue;
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = sides[side](stroke.width / 2);
    emit({
      op: 'path',
      path: {
        segments: [
          ['M', x1, y1],
          ['L', x2, y2],
        ],
      },
      stroke: drawnStroke(stroke),
    });
  }
}
