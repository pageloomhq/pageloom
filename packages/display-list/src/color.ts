// Colours as templates write them, and the plain conversions between RGB and CMYK (adr/0130).
import type { Cmyk, Color, Rgb } from './types';

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
// Four parts from 0 to 1, as the template schema's pattern allows.
const CMYK = /^cmyk\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*\)$/i;

/** `#rrggbb` or `cmyk(c m y k)` with parts from 0 to 1; undefined for anything else. */
export function parseColor(text: string): Color | undefined {
  const hex = HEX.exec(text);
  if (hex) return [1, 2, 3].map((i) => Number.parseInt(hex[i] as string, 16) / 255) as Rgb;
  const cmyk = CMYK.exec(text);
  if (!cmyk) return undefined;
  const parts = [1, 2, 3, 4].map((i) => Number(cmyk[i]));
  return parts.every((part) => Number.isFinite(part) && part >= 0 && part <= 1)
    ? (parts as Cmyk)
    : undefined;
}

export const isCmyk = (color: Color): color is Cmyk => color.length === 4;

/** How a CMYK colour looks on screen, without colour management: each ink takes its share of light. */
export function toRgb(color: Color): Rgb {
  if (!isCmyk(color)) return color;
  const [c, m, y, k] = color;
  return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
}

/** RGB as inks, with all the grey in black (full black generation), without colour management. */
export function toCmyk(color: Color): Cmyk {
  if (isCmyk(color)) return color;
  const [r, g, b] = color;
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return [0, 0, 0, 1];
  const ink = (part: number) => (1 - part - k) / (1 - k);
  return [ink(r), ink(g), ink(b), k];
}
