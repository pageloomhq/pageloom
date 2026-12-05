// A page of images, clipping and opacity built straight from display commands, for the golden and
// canvas checks of the backends (adr/0046).
import type { DisplayCommand, DisplayList, PathData } from '../packages/display-list/src/index';
import { JPEG, png } from '../packages/pdf/src/image/fixtures';
import { createPdfWriter } from '../packages/pdf/src/index';
import { wasmPath } from './spike-scripts';

/** Rows of a PNG, unfiltered, from the bytes of each pixel. */
function rows(width: number, height: number, pixel: (x: number, y: number) => number[]) {
  return Array.from({ length: height }, (_, y) => [
    0,
    ...Array.from({ length: width }, (_, x) => pixel(x, y)).flat(),
  ]).flat();
}

// A green disc that fades out to its right, on nothing.
const disc = png({
  width: 64,
  height: 64,
  type: 6,
  raw: rows(64, 64, (x, y) => {
    const inside = (x - 31.5) ** 2 + (y - 31.5) ** 2 <= 30 ** 2;
    return [27, 127, 59, inside ? 255 - x * 3 : 0];
  }),
});
// Eight squares across and down, in two colours of a palette.
const board = png({
  width: 64,
  height: 64,
  type: 3,
  palette: [31, 78, 140, 251, 227, 192],
  raw: rows(64, 64, (x, y) => [((x >> 3) + (y >> 3)) % 2]),
});
const grey = png({
  width: 64,
  height: 32,
  type: 0,
  raw: rows(64, 32, (x) => [x < 32 ? 64 : 192]),
});

// The photo with EXIF data that says to turn it a quarter, which neither backend is to do.
const turned = Uint8Array.from([
  ...JPEG.subarray(0, 2),
  ...[0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0],
  ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0],
  ...JPEG.subarray(2),
]);

export const IMAGES = [
  { id: 'turned', data: turned },
  { id: 'photo', data: JPEG },
  { id: 'disc', data: disc },
  { id: 'board', data: board },
  { id: 'grey', data: grey },
];

const box = (x: number, y: number, width: number, height: number): PathData => ({
  segments: [
    ['M', x, y],
    ['L', x + width, y],
    ['L', x + width, y + height],
    ['L', x, y + height],
    ['Z'],
  ],
});
const image = (assetId: string, x: number, y: number, width: number, height: number) => ({
  op: 'image' as const,
  assetId,
  x,
  y,
  width,
  height,
});

// A diamond, to clip to.
const diamond: PathData = {
  segments: [['M', 182, 90], ['L', 214, 122], ['L', 182, 154], ['L', 150, 122], ['Z']],
};

const commands: DisplayCommand[] = [
  image('photo', 10, 10, 128, 64),
  { op: 'path', path: box(150, 10, 64, 64), fill: { kind: 'solid', color: [0.98, 0.8, 0.2] } },
  image('disc', 150, 10, 64, 64),
  image('board', 10, 90, 64, 64),
  image('grey', 80, 90, 64, 32),
  { op: 'save' },
  { op: 'clip', path: diamond },
  image('board', 150, 90, 64, 64),
  { op: 'restore' },
  { op: 'save' },
  { op: 'opacity', value: 0.4 },
  image('photo', 80, 126, 64, 32),
  { op: 'restore' },
  { op: 'path', path: box(10, 160, 204, 4), fill: { kind: 'solid', color: [0, 0, 0] } },
  image('turned', 10, 176, 128, 64),
  { op: 'save' },
  { op: 'opacity', value: 0.5 },
  {
    op: 'path',
    path: box(160, 186, 44, 44),
    fill: { kind: 'solid', color: [1, 0, 0] },
    stroke: { width: 16, paint: { kind: 'solid', color: [0, 0, 1] } },
  },
  { op: 'restore' },
];

export const imagesPage: DisplayList = {
  // A4, as every golden case is; the pictures stand at its top.
  pageSize: { width: 595.28, height: 841.89 },
  commands,
  resources: { fonts: [], images: IMAGES.map(({ id }) => id) },
};

export async function writeImagesPdf(): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const subsetter = await Bun.file(wasmPath('harfbuzz-subset.wasm')).bytes();
  const resources = { fonts: [], subsetter, images: IMAGES };
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), resources);
  await writer.addPage(imagesPage);
  await writer.finish();
  return Bun.concatArrayBuffers(chunks, Number.POSITIVE_INFINITY, true);
}
