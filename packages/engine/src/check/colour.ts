// Contrast as WCAG 2 measures it, and the nearest colour of text that has enough (adr/0161).
import type { Rgb } from './scene';

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

export const luminance = ([r, g, b]: Rgb) =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

export function contrast(a: Rgb, b: Rgb): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const hex = (colour: Rgb) =>
  `#${colour
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()}`;

/**
 * The text colour nearest to `text` with at least `ratio` against `background`: darker on a light background,
 * lighter on a dark one. Undefined if even black or white falls short.
 */
export function fixedColour(text: Rgb, background: Rgb, ratio: number): Rgb | undefined {
  const darker = contrast([0, 0, 0], background) >= contrast([1, 1, 1], background);
  const towards = (k: number): Rgb =>
    darker
      ? [text[0] * k, text[1] * k, text[2] * k]
      : [text[0] + (1 - text[0]) * k, text[1] + (1 - text[1]) * k, text[2] + (1 - text[2]) * k];
  // `k` keeps this much of the colour when darkening, or moves this far to white when lightening.
  const enough = (k: number) => contrast(towards(k), background) >= ratio + 0.005;
  if (darker ? !enough(0) : !enough(1)) return undefined;
  let [low, high] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (enough(mid) === darker) low = mid;
    else high = mid;
  }
  // Rounded to whole bytes, the way a hex colour shows it, away from the background.
  const towardsByte = darker ? Math.floor : Math.ceil;
  const found = towards(darker ? low : high).map(
    (channel) => towardsByte(channel * 255 - (darker ? -1e-9 : 1e-9)) / 255,
  ) as Rgb;
  return contrast(found, background) >= ratio ? found : towards(darker ? 0 : 1);
}
