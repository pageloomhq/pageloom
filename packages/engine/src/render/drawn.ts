// How much a document draws is bounded as a whole: a large code or shape over many pages would
// otherwise make more than memory holds (adr/0045).
import type { DisplayCommand } from '@pageloom/display-list';
import { renderError } from './error';

export const MOST_SEGMENTS = 5_000_000;

/** Counts the segments of the paths drawn, over every page of a document. */
export function createDrawBudget(most = MOST_SEGMENTS): (command: DisplayCommand) => void {
  let segments = 0;
  return (command) => {
    if (command.op !== 'path') return;
    segments += command.path.segments.length;
    if (segments > most) throw renderError('render.draw_limit');
  };
}
