// Every font of the manifest, read from disk.
import type { MemoryImage, MemoryPdf, PdfOptions } from '../packages/engine/src/index';
import { faces, MANIFEST } from './fonts';
import { renderOptions } from './slice-doc';
import { fontPath, wasmPath } from './spike-scripts';

export async function allFontFiles() {
  return Promise.all(
    MANIFEST.map(async ({ file }) => ({ file, data: await Bun.file(fontPath(file)).bytes() })),
  );
}

export async function allFontOptions(
  images: readonly MemoryImage[] = [],
  pdfs: readonly MemoryPdf[] = [],
): Promise<PdfOptions> {
  const subsetter = await Bun.file(wasmPath('harfbuzz-subset.wasm')).bytes();
  return renderOptions(faces(await allFontFiles()), subsetter, images, pdfs);
}
