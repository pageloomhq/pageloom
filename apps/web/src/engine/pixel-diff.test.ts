import { expect, test } from 'bun:test';
import { CHANNEL_TOLERANCE, diffPixels, MARK, type Pixels } from './pixel-diff';

const page = (width: number, height: number, fill = 255): Pixels => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4).fill(fill),
});
const paint = (image: Pixels, x: number, y: number, value: number) => {
  const i = (y * image.width + x) * 4;
  image.data.set([value, value, value, 255], i);
};
const pixel = (image: Pixels, x: number, y: number) => [
  ...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4),
];

test('equal pages have no marks and the draft shows faded', () => {
  const a = page(4, 3);
  paint(a, 1, 1, 0);
  const result = diffPixels(a, structuredClone(a));
  expect(result.changed).toBe(0);
  expect(result.share).toBe(0);
  // Black faded 75% towards white.
  expect(pixel(result.overlay, 1, 1)).toEqual([191, 191, 191, 255]);
  expect(pixel(result.overlay, 0, 0)).toEqual([255, 255, 255, 255]);
});

test('differing pixels are marked; small changes are anti-aliasing noise', () => {
  const a = page(4, 3);
  const b = page(4, 3);
  paint(b, 2, 0, 0);
  paint(b, 3, 2, 255 - CHANNEL_TOLERANCE);
  const result = diffPixels(a, b);
  expect(result.changed).toBe(1);
  expect(result.share).toBeCloseTo(1 / 12);
  expect(pixel(result.overlay, 2, 0)).toEqual([...MARK, 255]);
});

test('pages of different sizes compare over the larger, white past an edge', () => {
  const a = page(2, 2);
  const b = page(3, 2, 0);
  const result = diffPixels(a, b);
  expect(result.overlay.width).toBe(3);
  expect(result.changed).toBe(6);
  const blankAfter = diffPixels(page(3, 3), page(2, 2));
  expect(blankAfter.changed).toBe(0);
});
