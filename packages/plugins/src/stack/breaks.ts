import type { BreakOpportunity, LayoutBox } from '@pageloom/engine';

/**
 * Where a stack of these children may divide: after one that has height, if another follows that
 * has. Otherwise a part would hold nothing but padding, or be as tall as the whole. Each break
 * leaves the part above with its own padding below.
 */
export function breaksBetween(children: readonly LayoutBox[], bottom: number): BreakOpportunity[] {
  const last = children.findLastIndex((child) => child.height > 0);
  return children.flatMap((child, i): BreakOpportunity[] =>
    child.height > 0 && i < last
      ? [{ at: child.y + child.height + bottom, cost: 0, kind: 'between-children' }]
      : [],
  );
}
