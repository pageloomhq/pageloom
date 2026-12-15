// What `stack`, `row` and `grid` do alike: their padding, background and border.
import type { Box, BuiltInBlock, Paint, Stroke } from '@pageloom/core';
import type { Color, Paint as DrawnPaint } from '@pageloom/display-list';
import {
  type DrawContext,
  type LayoutBox,
  renderError,
  type ValidationIssue,
} from '@pageloom/engine';
import { rounded } from '../image/place';
import { issue, unsupported } from './issues';

export type ContainerBlock = Extract<BuiltInBlock, { t: 'stack' | 'row' | 'grid' }>;

export const NO_PADDING: Box = { top: 0, right: 0, bottom: 0, left: 0 };

/** What a container's box is drawn from. */
export interface Decoration {
  padding: Box;
  background?: Paint;
  border?: Partial<Record<'top' | 'right' | 'bottom' | 'left', Stroke>>;
  /** Of the background's and border's corners (adr/0090). */
  radius?: number;
}

export const decorationOf = ({
  padding,
  background,
  border,
  cornerRadius,
}: ContainerBlock): Decoration => ({
  padding: padding ?? NO_PADDING,
  ...(background && { background }),
  ...(border && { border }),
  ...(cornerRadius !== undefined && cornerRadius > 0 && { radius: cornerRadius }),
});

/** A box drawn at an opacity below 1 says so to the engine, which draws it and its content so. */
export const fadeOf = ({ opacity }: { opacity?: number }) =>
  opacity !== undefined && opacity < 1 ? { opacity } : {};

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** Two strokes that are drawn alike. */
const alike = (a: Stroke | undefined, b: Stroke | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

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
  if (block.background) issues.push(...fillIssues(block.background, `${path}.background`));
  for (const [side, stroke] of Object.entries(block.border ?? {})) {
    issues.push(...strokeIssues(stroke, `${path}.border.${side}`));
  }
  const border = block.border ?? {};
  if ((block.cornerRadius ?? 0) > 0 && !SIDES.every((side) => alike(border[side], border.top))) {
    const detail = 'Rounded corners take the same border on every side, or none.';
    issues.push(issue('render.unsupported', `${path}.cornerRadius`, detail));
  }
  return issues;
}

/** Issues with a line that is drawn. */
/** The most stops of a gradient, as the PDF writer takes them. */
const MOST_STOPS = 64;

/** A fill is a solid colour or a linear gradient (adr/0089). */
export function fillIssues(paint: Paint, path: string): ValidationIssue[] {
  if (paint.kind === 'solid') return [];
  if (paint.kind !== 'linear') {
    return [issue('render.unsupported', path, 'Only solid colours and linear gradients.')];
  }
  const { stops, angle } = paint;
  const ordered = stops.every((stop, i) => stop.at >= (stops[i - 1]?.at ?? 0) && stop.at <= 1);
  if (stops.length < 2 || stops.length > MOST_STOPS || !ordered || !Number.isFinite(angle)) {
    const detail = `From 2 to ${MOST_STOPS} stops, in order from 0 to 1, and a finite angle.`;
    return [issue('render.unsupported', path, detail)];
  }
  return [];
}

/**
 * A fill as drawn over a box. A linear gradient runs at its angle as in CSS (degrees clockwise from
 * the top, 180 runs downwards), through the box's centre, from corner to corner along that angle.
 */
export function drawnFill(paint: Paint, x: number, y: number, width: number, height: number) {
  if (paint.kind !== 'linear') return solid(paint);
  const radians = (paint.angle * Math.PI) / 180;
  // Exact at right angles, where sine and cosine leave a trace of rounding.
  const exact = (n: number) => Math.round(n * 1e12) / 1e12;
  const dx = exact(Math.sin(radians));
  const dy = exact(-Math.cos(radians));
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const cx = x + width / 2;
  const cy = y + height / 2;
  return {
    kind: 'linear',
    from: { x: cx - dx * half, y: cy - dy * half },
    to: { x: cx + dx * half, y: cy + dy * half },
    stops: paint.stops.map((stop) => ({ at: stop.at, color: colour(stop.color) })),
  } satisfies DrawnPaint;
}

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
  const { background, border = {}, radius = 0 } = content;
  if (background) {
    emit({
      op: 'path',
      path: { segments: rounded({ x, y, width, height }, radius) },
      fill: drawnFill(background, x, y, width, height),
    });
  }
  if (radius > 0) {
    // The same line all round (checked with the block), centred just inside the box's edge.
    const stroke = border.top;
    const half = (stroke?.width ?? 0) / 2;
    if (!stroke || !(stroke.width > 0) || stroke.width > Math.min(width, height) / 2) return;
    const inside = { x: x + half, y: y + half, width: width - 2 * half, height: height - 2 * half };
    const corner = Math.min(radius, width / 2, height / 2) - half;
    emit({
      op: 'path',
      path: { segments: rounded(inside, Math.max(0, corner)) },
      stroke: drawnStroke(stroke),
    });
    return;
  }
  const sides = {
    top: (inset: number) => [x, y + inset, x + width, y + inset],
    right: (inset: number) => [x + width - inset, y, x + width - inset, y + height],
    bottom: (inset: number) => [x, y + height - inset, x + width, y + height - inset],
    left: (inset: number) => [x + inset, y, x + inset, y + height],
  };
  for (const side of SIDES) {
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
