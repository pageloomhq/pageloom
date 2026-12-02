// How text takes a box of a set height (adr/0026).
import type { TextBox } from '../contracts/text';
import { TextError } from './error';

/** The share of a box's free height that goes above the text. */
const ABOVE = { top: 0, middle: 0.5, bottom: 1 } as const;

/** Sizes tried when text shrinks are this many points apart, counted on its largest size. */
const STEP = 0.25;

/** Refuses a box whose numbers cannot be used, before any text is set in it. */
export function checkBox({ height, minSize }: TextBox): void {
  if (!(Number.isFinite(height) && height >= 0)) {
    throw new TextError('its box has no usable height');
  }
  if (minSize !== undefined && !(Number.isFinite(minSize) && minSize > 0)) {
    throw new TextError('its box has no usable minimum size');
  }
}

/**
 * The largest scale at which text fits, by binary search from its own size down to `floor`; `floor`
 * if none does. A smaller size can break lines worse than a larger one, so a larger step may also
 * fit, but the scale returned is one that was tried.
 */
export function shrinkScale(
  fits: (scale: number) => boolean,
  { largest, floor }: { largest: number; floor: number },
): number {
  if (floor >= 1 || fits(1)) return 1;
  const at = (step: number) => Math.max(floor, (largest - step * STEP) / largest);
  // `over` does not fit and `under` is taken to.
  let over = 0;
  let under = Math.ceil((largest * (1 - floor)) / STEP);
  if (!fits(at(under))) return floor;
  while (under - over > 1) {
    const middle = Math.floor((over + under) / 2);
    if (fits(at(middle))) under = middle;
    else over = middle;
  }
  return at(under);
}

/** How far down a box text of this height starts. Text that does not fit starts at the top. */
export function verticalOffset({ height, valign = 'top' }: TextBox, textHeight: number): number {
  return Math.max(0, height - textHeight) * ABOVE[valign];
}
