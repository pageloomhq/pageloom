// The items of a canvas, underlay or overlay: blocks that stand in frames (adr/0044).
import type { Block, CanvasItem } from '@pageloom/core';
import { renderError } from '../render/error';

/** The most items of one canvas, underlay or overlay: pushing compares each with those above. */
export const MOST_FRAMED = 2000;
// Far beyond any page, and well within what the PDF writer can write.
const FARTHEST = 1_000_000;

/**
 * Checks items as the template writes them, so that no data decides whether they are valid.
 * `path` names the list.
 */
export function checkFrames(items: readonly CanvasItem[], path: string, turns = false): void {
  if (items.length > MOST_FRAMED) {
    const detail = `It has at most ${MOST_FRAMED} items.`;
    throw renderError('render.unsupported', path, detail);
  }
  for (const [i, { frame }] of items.entries()) {
    const at = `${path}[${i}].frame`;
    // Underlays and overlays turn their items (adr/0102); a canvas in the body does not yet.
    if (frame.rotation && !turns) throw renderError('render.unsupported', `${at}.rotation`);
    if (frame.rotation !== undefined && !(Math.abs(frame.rotation) <= 360)) {
      throw renderError(
        'render.unsupported',
        `${at}.rotation`,
        'A rotation is from -360 to 360 degrees.',
      );
    }
    for (const key of ['x', 'y', 'w', 'h'] as const) {
      if (Math.abs(frame[key]) > FARTHEST) {
        const detail = `A frame stays within ${FARTHEST} points.`;
        throw renderError('render.unsupported', `${at}.${key}`, detail);
      }
    }
  }
}

/** What each item shows: one that shows nothing is left out, and none may show several. */
export function inFrames<T extends CanvasItem>(
  items: readonly T[],
  shown: readonly (readonly Block[])[],
): T[] {
  return items.flatMap((item, i) => {
    const [first, second] = shown[i] ?? [];
    if (second) {
      const detail = 'An item shows one block: put several in a stack.';
      throw renderError('render.unsupported', item.block.id, detail);
    }
    return first ? [{ ...item, block: first }] : [];
  });
}
