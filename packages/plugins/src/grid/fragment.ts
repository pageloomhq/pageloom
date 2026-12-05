import { type BreakOpportunity, renderError } from '@pageloom/engine';
import type { GridBox } from './layout';
import { breaksOf } from './rows';

// Positions are sums of fractions, which need not add up exactly.
const SLACK = 0.001;

/** Divides a grid between two rows. Each part has the grid's padding, background and border. */
export function fragment(box: GridBox, { at }: BreakOpportunity): [GridBox, GridBox] {
  const { content, children } = box;
  if (!content) throw renderError('render.block_too_tall', box.id, 'No row to divide at.');
  const { rows, padding } = content;
  const count = rows.filter((row) => row.bottom + padding.bottom <= at + SLACK).length;
  const last = rows[count - 1];
  const next = rows[count];
  if (!last || !next) throw renderError('render.block_too_tall', box.id, 'No row to divide at.');
  const shift = next.top - padding.top;
  const part = (held: typeof children, found: typeof rows, height: number): GridBox => ({
    ...box,
    height,
    content: { ...content, rows: found },
    children: held,
    breaks: breaksOf(found, padding.bottom),
  });
  return [
    part(children.slice(0, last.cells), rows.slice(0, count), last.bottom + padding.bottom),
    part(
      children.slice(last.cells).map((child) => ({ ...child, y: child.y - shift })),
      rows.slice(count).map((row) => ({
        top: row.top - shift,
        bottom: row.bottom - shift,
        cells: row.cells - last.cells,
      })),
      box.height - shift,
    ),
  ];
}
