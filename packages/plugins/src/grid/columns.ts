import type { Block, Width } from '@pageloom/core';
import { renderError } from '@pageloom/engine';
import type { ContainerBlock } from '../shared/container';

/** The most columns of a grid: each costs room and work, with or without cells. */
export const MAX_COLUMNS = 100;

/** The widths asked for, one for each column. */
export function columnsOf({ id, columns, widths }: ContainerBlock): (Width | undefined)[] {
  const count = columns ?? widths?.length ?? 0;
  const refuse = (detail: string) => renderError('render.unsupported', `${id}.columns`, detail);
  if (count < 1 || (widths && widths.length !== count)) {
    throw refuse('A grid needs a count of columns, or a width for each.');
  }
  if (count > MAX_COLUMNS) throw refuse(`A grid has at most ${MAX_COLUMNS} columns.`);
  return Array.from({ length: count }, (_, i) => widths?.[i]);
}

/** The cells of each column, gathered in one pass. */
export function cellsByColumn(children: readonly Block[], count: number): Block[][] {
  const found = Array.from({ length: count }, (): Block[] => []);
  for (const [i, child] of children.entries()) found[i % count]?.push(child);
  return found;
}
