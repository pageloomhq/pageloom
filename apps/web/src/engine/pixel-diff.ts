// The visual difference of two drawn pages for the publish dialog (adr/0162): the draft's page faded, with
// every pixel that differs from the published page marked. Pages of different sizes are compared over the
// larger size, white past either page's edge.

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, 4 bytes a pixel, rows top to bottom. */
  data: Uint8ClampedArray;
}

/** A channel must move this much (of 255) to count, so anti-aliasing noise does not. */
export const CHANNEL_TOLERANCE = 24;
/** The mark: a strong red that reads on white and over faded text. */
export const MARK = [225, 29, 72] as const;

const at = (image: Pixels, x: number, y: number, channel: number) =>
  x < image.width && y < image.height
    ? (image.data[(y * image.width + x) * 4 + channel] ?? 255)
    : 255;

/**
 * Compares `before` with `after`: the overlay is `after` mixed 75% towards white, with differing pixels in
 * `MARK`; `changed` counts them and `share` is their part of all pixels.
 */
export function diffPixels(
  before: Pixels,
  after: Pixels,
): { overlay: Pixels; changed: number; share: number } {
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);
  const data = new Uint8ClampedArray(width * height * 4);
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let differs = false;
      for (let c = 0; c < 3; c++) {
        if (Math.abs(at(before, x, y, c) - at(after, x, y, c)) > CHANNEL_TOLERANCE) differs = true;
      }
      if (differs) {
        changed++;
        data[i] = MARK[0];
        data[i + 1] = MARK[1];
        data[i + 2] = MARK[2];
      } else {
        for (let c = 0; c < 3; c++) data[i + c] = 255 - (255 - at(after, x, y, c)) * 0.25;
      }
      data[i + 3] = 255;
    }
  }
  return { overlay: { width, height, data }, changed, share: changed / (width * height || 1) };
}
