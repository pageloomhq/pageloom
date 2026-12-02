// How text takes a box of a set height (adr/0026).
import type { TextBox } from '../contracts/text';
import { TextError } from './error';

/** The share of a box's free height that goes above the text. */
const ABOVE = { top: 0, middle: 0.5, bottom: 1 } as const;

/** How far down a box text of this height starts. Text that does not fit starts at the top. */
export function verticalOffset({ height, valign = 'top' }: TextBox, textHeight: number): number {
  if (!(Number.isFinite(height) && height >= 0)) {
    throw new TextError('its box has no usable height');
  }
  return Math.max(0, height - textHeight) * ABOVE[valign];
}
