// Where the tabs of a line take the text (adr/0022).

/** How far apart the stops are where a paragraph gives none, in points. */
const INTERVAL = 36;

export interface TabSettings {
  /** Positions of left tab stops from the start of the paragraph's box, rising. */
  stops: readonly number[];
  /** Where the paragraph's lines start in that box, but for a first line's indent. */
  origin: number;
}

/** The text between two tabs, or a tab and an end of the line, and where it starts on the line. */
export interface Field {
  from: number;
  to: number;
  x: number;
}

export interface TabbedLine {
  fields: Field[];
  /** Infinite where a tab has no room and belongs on the next line. */
  width: number;
}

/** The first stop after `x`, which is measured from the start of the box. */
function nextStop(stops: readonly number[], x: number, tolerance: number): number {
  const found = stops.find((stop) => stop > x + tolerance);
  return found ?? (Math.floor((x + tolerance) / INTERVAL) + 1) * INTERVAL;
}

/**
 * Sets the fields of a line one after another. `tabs` are the offsets of its tabs, `start` where
 * the line starts in the box and `room` how wide it may be. A stop beyond that holds the text at
 * the line's end; one tab may stand there, and the next belongs on another line.
 */
export function tabbedLine(
  [from, to]: [number, number],
  tabs: readonly number[],
  { stops, start, room }: { stops: readonly number[]; start: number; room: number },
  widthOf: (from: number, to: number) => number,
  tolerance: number,
): TabbedLine {
  const fields: Field[] = [];
  let at = from;
  let x = 0;
  // Whether a tab has taken the text to the line's end.
  let held = false;
  for (const tab of tabs) {
    const width = widthOf(at, tab);
    fields.push({ from: at, to: tab, x });
    x += width;
    // Nothing but characters without width since then would let any number of tabs stand there.
    if (held && width <= tolerance) {
      return { fields, width: Number.POSITIVE_INFINITY };
    }
    const stop = nextStop(stops, start + x, tolerance) - start;
    x = Math.max(x, Math.min(stop, room));
    held = x >= room - tolerance;
    at = tab + 1;
  }
  fields.push({ from: at, to, x });
  return { fields, width: x + widthOf(at, to) };
}
