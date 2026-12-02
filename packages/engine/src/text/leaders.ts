// The strokes that fill the room a tab leaves empty (adr/0023). They are shapes, not text.
import type { Paint } from '@pageloom/display-list';
import type { LeaderLine } from '../contracts/layout';
import type { Gap } from './tabs';

// All in shares of the type size of the tab.
const PATTERNS = {
  // Round ends make a dot of a dash too short to see; renderers may drop one of no length.
  dot: { dash: 0.001, pitch: 0.3, thickness: 0.1, rise: 0.05 },
  dash: { dash: 0.3, pitch: 0.5, thickness: 0.05, rise: 0.25 },
};
/** Left empty between the text and dots or dashes. */
const INSET = 0.15;
const LINE = 0.05;

/**
 * The stroke for a gap on a line whose left end is at `x`. Dots and dashes stand at multiples of
 * their pitch from where `x` is measured from, so that they line up from line to line. `y` is the
 * baseline. Nothing is drawn where not one fits.
 */
export function leaderLine(
  { leader, from, to }: Gap,
  { x, y, size, color }: { x: number; y: number; size: number; color: Paint },
): LeaderLine | undefined {
  if (leader === 'line') {
    const stroke = { paint: color, width: LINE * size };
    return { x: x + from, y, length: to - from, stroke };
  }
  const pattern = PATTERNS[leader];
  const dash = pattern.dash * size;
  const pitch = pattern.pitch * size;
  const thickness = pattern.thickness * size;
  // Round ends reach past the dash by half its thickness.
  const round = leader === 'dot';
  const reach = INSET * size + (round ? thickness / 2 : 0);
  const first = Math.ceil((x + from + reach) / pitch);
  const last = Math.floor((x + to - reach - dash) / pitch);
  if (!(last >= first)) return undefined;
  return {
    x: first * pitch,
    y: y - pattern.rise * size,
    length: (last - first) * pitch + dash,
    stroke: {
      paint: color,
      width: thickness,
      dash: [dash, pitch - dash],
      ...(round && { cap: 'round' as const }),
    },
  };
}
