import { type BreakOpportunity, renderError } from '@pageloom/engine';
import { breaksBetween } from './breaks';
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
