/// <reference lib="dom" />
// Runs in Chromium: draws a page of items with the canvas backend and returns it as PNG.
import { drawPage } from '../packages/engine/src/canvas/draw';
import { type LoadedFont, loadFont } from '../packages/engine/src/text/shape';
import type { PdfPage } from '../packages/pdf/src/index';

let fonts: Promise<LoadedFont[]> | undefined;

const load = (ids: string[]) =>
  Promise.all(
    ids.map(async (id) => {
      const response = await fetch(`/fonts/${id}`);
      if (!response.ok) throw new Error(`font ${id}: ${response.status}`);
      return loadFont({ id, data: new Uint8Array(await response.arrayBuffer()) });
    }),
  );

export async function draw(page: PdfPage, scale: number, fontIds: string[]): Promise<string> {
  fonts ??= load(fontIds);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(page.width * scale);
  canvas.height = Math.ceil(page.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2D canvas');
  // The page may end inside the last row or column of pixels.
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  drawPage(context, page, {
    fonts: await fonts,
    scale,
    createPath: (data) => new Path2D(data),
  });
  return canvas.toDataURL('image/png');
}

Object.assign(window, { drawPageloomPage: draw });
