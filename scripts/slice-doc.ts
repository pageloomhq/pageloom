// Renders a template and data with the built-in blocks and fonts from the repository, the same way
// in Bun and in a browser.
import type { JsonValue } from '../packages/core/src/index';
import {
  createMemoryResources,
  type LaidOutDocument,
  type MemoryFont,
  type MemoryImage,
  type MemoryPdf,
  type PdfOptions,
  writeDocument,
} from '../packages/engine/src/index';
import { builtinPlugins } from '../packages/plugins/src/index';
import { faces } from './fonts';
import { FONT_FILES, type SpikeResources } from './spike-scripts-doc';

export async function renderOptions(
  fonts: readonly MemoryFont[],
  subsetter: Uint8Array,
  images: readonly MemoryImage[] = [],
  pdfs: readonly MemoryPdf[] = [],
): Promise<PdfOptions> {
  const resources = await createMemoryResources(fonts, images, pdfs);
  return { plugins: builtinPlugins, resources, subsetter };
}

/** Options with the fonts of the slice and the spikes: `FONT_FILES`, in that order. */
export function sliceOptions({ fonts, subsetter }: SpikeResources): Promise<PdfOptions> {
  const files = FONT_FILES.map((file, i) => {
    const data = fonts[i];
    if (!data) throw new Error(`no font ${file}`);
    return { file, data };
  });
  return renderOptions(faces(files), subsetter);
}

export interface Rendered extends LaidOutDocument {
  pdf: Uint8Array;
}

export async function renderDocument(
  options: PdfOptions,
  template: unknown,
  data: JsonValue,
): Promise<Rendered> {
  const chunks: Uint8Array[] = [];
  const document = await writeDocument(
    (chunk) => void chunks.push(chunk.slice()),
    template,
    data,
    options,
  );
  const pdf = new Uint8Array(await new Blob(chunks as Uint8Array<ArrayBuffer>[]).arrayBuffer());
  return { ...document, pdf };
}
