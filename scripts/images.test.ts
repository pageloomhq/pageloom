import { expect, test } from 'bun:test';
import { rasterizePdf } from '../packages/testing/src/raster';
import { writeImagesPdf } from './images-doc';

test('a reader of the PDF shows each image, clipped and see-through as asked', async () => {
  const [page] = rasterizePdf(await writeImagesPdf(), 2);
  const { width, data } = page as NonNullable<typeof page>;
  const channels = data.length / (width * (page as NonNullable<typeof page>).height);
  /** The colour at a point of the page, in points from its top left. */
  const at = (x: number, y: number) => {
    const from = (Math.round(y * 2) * width + Math.round(x * 2)) * channels;
    return [data[from] as number, data[from + 1] as number, data[from + 2] as number];
  };
  const near = (x: number, y: number, [r, g, b]: number[], by = 12) => {
    for (const [i, value] of at(x, y).entries()) {
      expect(Math.abs(value - ([r, g, b][i] as number))).toBeLessThanOrEqual(by);
    }
  };
  // The two halves of the JPEG.
  near(30, 40, [255, 0, 0]);
  near(120, 40, [0, 0, 255]);
  // The disc over yellow: nearly opaque at its left, 72 of 255 near its right, absent at a corner.
  near(153, 42, [33, 130, 58]);
  near(211, 42, [187, 182, 53]);
  near(152, 12, [250, 204, 51]);
  // Two squares of the board, from its palette.
  near(14, 94, [31, 78, 140]);
  near(22, 94, [251, 227, 192]);
  near(96, 106, [64, 64, 64]);
  near(128, 106, [192, 192, 192]);
  // Outside the diamond nothing is drawn, inside it the board is.
  near(152, 92, [255, 255, 255]);
  expect(at(182, 122)).not.toEqual([255, 255, 255]);
  // The JPEG at 0.4 over white.
  near(90, 142, [255, 153, 153]);
  // Not turned by its EXIF data: red at the left and blue at the right still.
  near(30, 208, [255, 0, 0]);
  near(120, 208, [0, 0, 255]);
  // Half see-through: the fill, and the border where it lies over the fill and beside it.
  near(182, 208, [255, 127, 127]);
  near(164, 208, [127, 63, 191]);
  near(156, 208, [127, 127, 255]);
});
