// Page numbers in the styles a template may ask for (item 2.3, adr/0066). The ranges follow CSS
// counter styles: Roman numerals go from 1 to 3999 and letters from 1 up; outside them, digits.
import type { NumberStyle } from '@pageloom/core';

const ROMAN: [number, string][] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

function roman(value: number): string {
  let rest = value;
  let out = '';
  for (const [size, letters] of ROMAN) {
    while (rest >= size) {
      out += letters;
      rest -= size;
    }
  }
  return out;
}

/** a to z, then aa, ab and on: counting in base 26 with no zero. */
function letters(value: number): string {
  let rest = value;
  let out = '';
  while (rest > 0) {
    rest -= 1;
    out = String.fromCharCode(97 + (rest % 26)) + out;
    rest = Math.floor(rest / 26);
  }
  return out;
}

/** A whole number written in a page number style. */
export function formatNumber(value: number, style: NumberStyle = '1'): string {
  if (style === 'i' || style === 'I') {
    if (value < 1 || value > 3999) return String(value);
    return style === 'i' ? roman(value) : roman(value).toUpperCase();
  }
  if (style === 'a' || style === 'A') {
    if (value < 1) return String(value);
    return style === 'a' ? letters(value) : letters(value).toUpperCase();
  }
  return String(value);
}
