// Where the tabs of a line take the text (adr/0022, adr/0023).
import type { TabStop } from '@pageloom/core';

/** How far apart the stops are where a paragraph gives none, in points. */
const INTERVAL = 36;

export interface TabSettings {
  /** Tab stops by their positions from the start of the paragraph's box, rising. */
  stops: readonly TabStop[];
  /** Where the paragraph's lines start in that box, but for a first line's indent. */
  origin: number;
}

/** The text between two tabs, or a tab and an end of the line, and where it starts on the line. */
export interface Field {
  from: number;
  to: number;
  x: number;
  /** The kind of the stop its tab took it to; none for the first field of a line. */
  kind?: TabStop['kind'];
}

/** The room a tab with a leader left empty, from one place on the line to another. */
export interface Gap {
  leader: Exclude<NonNullable<TabStop['leader']>, 'none'>;
  /** The tab's offset. */
  at: number;
  from: number;
  to: number;
}

export interface TabbedLine {
  fields: Field[];
  gaps: Gap[];
  /** Infinite where a tab has no room and belongs on the next line. */
  width: number;
}

/** The widths of a field: all of it, and what comes before its first decimal point. */
export interface FieldWidths {
  whole(from: number, to: number): number;
  /** All of it where it has no point. */
  integer(from: number, to: number): number;
}

/** The first stop after `x`, which is measured from the start of the box. */
function nextStop(stops: readonly TabStop[], x: number, tolerance: number): TabStop {
  const found = stops.find((stop) => stop.position > x + tolerance);
  if (found) return found;
  return { position: (Math.floor((x + tolerance) / INTERVAL) + 1) * INTERVAL, kind: 'left' };
}

/**
 * Sets the fields of a line one after another. `tabs` are the offsets of its tabs, `start` where
 * the line starts in the box and `room` how wide it may be. A stop beyond that holds the text at
 * the line's end; one tab may stand there, and the next belongs on another line. Text that is not
 * aligned left starts where the text before it ends if it does not fit before its stop.
 */
export function tabbedLine(
  [from, to]: [number, number],
  tabs: readonly number[],
  { stops, start, room }: { stops: readonly TabStop[]; start: number; room: number },
  widths: FieldWidths,
  tolerance: number,
): TabbedLine {
  const first = tabs[0] ?? to;
  const fields: Field[] = [{ from, to: first, x: 0 }];
  const gaps: Gap[] = [];
  let x = 0;
  let width = widths.whole(from, first);
  // Whether a tab has taken the text to the line's end.
  let held = false;
  for (const [i, tab] of tabs.entries()) {
    // Nothing but characters without width since then would let any number of tabs stand there.
    if (held && width <= tolerance) {
      return { fields, gaps, width: Number.POSITIVE_INFINITY };
    }
    const end = x + width;
    const next = tabs[i + 1] ?? to;
    const stop = nextStop(stops, start + end, tolerance);
    const position = stop.position - start;
    width = widths.whole(tab + 1, next);
    let target: number;
    if (stop.kind === 'left') target = Math.min(position, room);
    else if (stop.kind === 'right') target = Math.min(position, room) - width;
    else {
      const before = stop.kind === 'center' ? width / 2 : widths.integer(tab + 1, next);
      target = Math.min(position - before, room - width);
    }
    x = Math.max(end, target);
    held = x >= room - tolerance;
    const { leader = 'none' } = stop;
    if (leader !== 'none' && x - end > tolerance) gaps.push({ leader, at: tab, from: end, to: x });
    fields.push({ from: tab + 1, to: next, x, kind: stop.kind });
  }
  return { fields, gaps, width: x + width };
}
