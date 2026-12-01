import pixelmatch from 'pixelmatch';
import type { Raster } from './image';

export interface CompareOptions {
  /** How far apart two colours may be, from 0 (exact) to 1. */
  threshold?: number;
  /** Ignore pixels that look like smoothing at the edge of a shape. */
  ignoreAntialiasing?: boolean;
}

export interface Comparison {
  /** Pixels that differ. All of them if the sizes differ. */
  differing: number;
  /** The most differing pixels in any square tile of `TILE` pixels. */
  worstTile: number;
  /**
   * The largest difference between the average colours of a tile, in levels of 255. It finds
   * colours that are slightly wrong everywhere, which a pixel threshold lets through.
   */
  worstColour: number;
  /** Differences marked in red; absent if the sizes differ. */
  diff?: Raster;
}

export const TILE = 16;

export function compareRasters(
  expected: Raster,
  actual: Raster,
  { threshold = 0, ignoreAntialiasing = false }: CompareOptions = {},
): Comparison {
  const { width, height } = expected;
  if (actual.width !== width || actual.height !== height) {
    const differing = Math.max(width * height, actual.width * actual.height);
    return { differing, worstTile: TILE * TILE, worstColour: 255 };
  }
  const diff = { width, height, data: new Uint8Array(width * height * 4) };
  const options = { threshold, includeAA: !ignoreAntialiasing, diffMask: true };
  const differing = pixelmatch(expected.data, actual.data, diff.data, width, height, options);

  // With a mask, only differing and smoothing pixels are drawn: differing ones are pure red.
  const tiles = new Map<number, number>();
  const across = Math.ceil(width / TILE);
  for (let i = 0; i < width * height; i++) {
    const at = i * 4;
    if (diff.data[at] !== 255 || diff.data[at + 1] !== 0 || diff.data[at + 3] === 0) continue;
    const tile = Math.floor(Math.floor(i / width) / TILE) * across + Math.floor((i % width) / TILE);
    tiles.set(tile, (tiles.get(tile) ?? 0) + 1);
  }
  const worstTile = [...tiles.values()].reduce((most, count) => Math.max(most, count), 0);

  // On white, so the image can be saved without transparency.
  for (let at = 0; at < diff.data.length; at += 4) {
    if (diff.data[at + 3] === 0) diff.data.fill(255, at, at + 4);
  }
  return { differing, worstTile, worstColour: worstColour(expected, actual), diff };
}

function worstColour({ width, height, data }: Raster, actual: Raster): number {
  let worst = 0;
  for (let top = 0; top < height; top += TILE) {
    for (let left = 0; left < width; left += TILE) {
      const right = Math.min(left + TILE, width);
      const bottom = Math.min(top + TILE, height);
      const sums = [0, 0, 0];
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const at = (y * width + x) * 4;
          for (let c = 0; c < 3; c++) {
            sums[c] = (sums[c] ?? 0) + (data[at + c] ?? 0) - (actual.data[at + c] ?? 0);
          }
        }
      }
      const pixels = (right - left) * (bottom - top);
      worst = Math.max(worst, ...sums.map((sum) => Math.abs(sum) / pixels));
    }
  }
  return worst;
}
