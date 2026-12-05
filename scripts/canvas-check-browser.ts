/// <reference lib="dom" />
// Runs in Chromium: draws an encoded display list with the canvas backend and returns it as PNG.

import { decodeDisplayList } from '../packages/display-list/src/index';
import { drawPage } from '../packages/engine/src/canvas/draw';
import { type LoadedFont, loadFont } from '../packages/engine/src/text/shape';

// Each font is fetched and parsed once.
const fonts = new Map<string, Promise<LoadedFont>>();

async function fetchFont(id: string): Promise<LoadedFont> {
  const response = await fetch(`/fonts/${id}`);
  if (!response.ok) throw new Error(`font ${id}: ${response.status}`);
  return loadFont({ id, data: new Uint8Array(await response.arrayBuffer()) });
}

const load = (ids: string[]) =>
  Promise.all(
    ids.map((id) => {
      const found = fonts.get(id) ?? fetchFont(id);
      fonts.set(id, found);
      return found;
    }),
  );

/** Images by ID, given as base64, decoded as the PDF shows them: not turned, colours as they are. */
async function decode(images: [string, string][]): Promise<Map<string, ImageBitmap>> {
  const made = images.map(async ([id, base64]): Promise<[string, ImageBitmap]> => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const options = { imageOrientation: 'none', colorSpaceConversion: 'none' } as never;
    return [id, await createImageBitmap(new Blob([bytes]), options)];
  });
  return new Map(await Promise.all(made));
}

export async function draw(
  encoded: string,
  scale: number,
  fontIds: string[],
  images: [string, string][] = [],
): Promise<string> {
  const list = decodeDisplayList(Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0)));
  const { width, height } = list.pageSize;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2D canvas');
  // The page may end inside the last row or column of pixels.
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  // As a PDF reader enlarges an image that does not ask to be smoothed.
  context.imageSmoothingEnabled = false;
  drawPage(context, list, {
    images: await decode(images),
    fonts: await load(fontIds),
    scale,
    createPath: (data) => new Path2D(data),
  });
  return canvas.toDataURL('image/png');
}

Object.assign(window, { drawPageloomPage: draw });
