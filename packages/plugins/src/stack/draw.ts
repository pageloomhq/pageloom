// The background, then each side of the border, drawn just inside the box.
import type { Paint, Stroke } from '@pageloom/core';
import type { Color } from '@pageloom/display-list';
import type { DrawContext } from '@pageloom/engine';
import type { StackBox } from './layout';

/** `#rrggbb`, which the template's schema has checked, as parts from 0 to 1. */
const colour = (value: string): Color =>
  [1, 3, 5].map((at) => Number.parseInt(value.slice(at, at + 2), 16) / 255) as Color;

const solid = (paint: Paint) => {
  // Other paints are refused when the block is checked.
  const value = paint.kind === 'solid' ? paint.color : '#000000';
  return { kind: 'solid' as const, color: colour(value) };
};

const line = ({ paint, width, dash, cap, join }: Stroke) => ({
  paint: solid(paint),
  width,
  ...(dash && { dash }),
  ...(cap && { cap }),
  ...(join && { join }),
});

export function draw({ content, width, height }: StackBox, { origin, emit }: DrawContext): void {
  if (!content) return;
  const { x, y } = origin;
  const { background, border = {} } = content;
  if (background) {
    const corners = [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ] as const;
    emit({
      op: 'path',
      path: {
        segments: [
          ['M', ...corners[0]],
          ['L', ...corners[1]],
          ['L', ...corners[2]],
          ['L', ...corners[3]],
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
      stroke: line(stroke),
    });
  }
}
