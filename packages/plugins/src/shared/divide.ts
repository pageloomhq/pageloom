// Dividing a box between children set one under another, for stacks and key-value lists.
import type { Box } from '@pageloom/core';
import { type BreakOpportunity, type LayoutBox, renderError } from '@pageloom/engine';

// Positions are sums of fractions, which need not add up exactly.
const SLACK = 0.001;

/**
 * Where such a box may divide: after a child that has height, if another follows that has.
 * Otherwise a part would hold nothing but padding, or be as tall as the whole. Each break leaves
 * the part above with its own padding below.
 */
export function breaksBetween(children: readonly LayoutBox[], bottom: number): BreakOpportunity[] {
  const last = children.findLastIndex((child) => child.height > 0);
  return children.flatMap((child, i): BreakOpportunity[] =>
    child.height > 0 && i < last
      ? [{ at: child.y + child.height + bottom, cost: 0, kind: 'between-children' }]
      : [],
  );
}

/** Divides between two children. Each part has the box's padding, background and border. */
export function divide<C extends { padding?: Box }>(
  box: LayoutBox<C>,
  { at }: BreakOpportunity,
): [LayoutBox<C>, LayoutBox<C>] {
  const { content, children } = box;
  const { top = 0, bottom = 0 } = content?.padding ?? {};
  const count = children.filter((child) => child.y + child.height + bottom <= at + SLACK).length;
  const last = children[count - 1];
  const next = children[count];
  if (!last || !next) throw renderError('render.block_too_tall', box.id, 'No child to divide at.');
  const shift = next.y - top;
  const part = (held: typeof children, height: number) => ({
    ...box,
    height,
    children: held,
    breaks: breaksBetween(held, bottom),
  });
  return [
    part(children.slice(0, count), last.y + last.height + bottom),
    part(
      children.slice(count).map((child) => ({ ...child, y: child.y - shift })),
      box.height - shift,
    ),
  ];
}
