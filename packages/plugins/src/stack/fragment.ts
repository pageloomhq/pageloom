import { type BreakOpportunity, renderError } from '@pageloom/engine';
import type { StackBox } from './layout';

// Positions are sums of fractions, which need not add up exactly.
const SLACK = 0.001;

/** Divides a stack between two children. Each part has the stack's padding, background and border. */
export function fragment(box: StackBox, { at }: BreakOpportunity): [StackBox, StackBox] {
  const { content, children } = box;
  const { top = 0, bottom = 0 } = content?.padding ?? {};
  const count = children.filter((child) => child.y + child.height + bottom <= at + SLACK).length;
  const last = children[count - 1];
  const next = children[count];
  if (!last || !next) throw renderError('render.block_too_tall', box.id, 'No child to divide at.');
  const head = last.y + last.height + bottom;
  const shift = next.y - top;
  return [
    {
      ...box,
      height: head,
      children: children.slice(0, count),
      breaks: box.breaks.filter((found) => found.at < head - SLACK),
    },
    {
      ...box,
      height: box.height - shift,
      children: children.slice(count).map((child) => ({ ...child, y: child.y - shift })),
      breaks: box.breaks
        .filter((found) => found.at > head + SLACK)
        .map((found) => ({ ...found, at: found.at - shift })),
    },
  ];
}
