// Renders a template and data with the built-in blocks and the repository's fonts, the same way in
// Bun and in a browser.
import type { JsonValue } from '../packages/core/src/index';
import {
  createMemoryResources,
  type LaidOutDocument,
  type MemoryFont,
  type PdfOptions,
  writeDocument,
} from '../packages/engine/src/index';
import { builtinPlugins } from '../packages/plugins/src/index';
import { FONT_FILES, type SpikeResources } from './spike-scripts-doc';

// In the order of `FONT_FILES`.
const FACES: Pick<MemoryFont, 'family' | 'scripts'>[] = [
  { family: 'Noto Sans', scripts: ['Latn'] },
  { family: 'Noto Sans Devanagari', scripts: ['Deva'] },
  { family: 'Noto Sans Arabic', scripts: ['Arab'] },
];

export async function renderOptions({ fonts, subsetter }: SpikeResources): Promise<PdfOptions> {
  const faces = FONT_FILES.map((id, i): MemoryFont => {
    const face = FACES[i];
    const data = fonts[i];
    if (!face || !data) throw new Error(`no font ${id}`);
    return { id, ...face, weight: 400, style: 'normal', data };
  });
  return { plugins: builtinPlugins, resources: await createMemoryResources(faces), subsetter };
}

export interface Rendered extends LaidOutDocument {
  pdf: Uint8Array;
}

export async function renderDocument(
  resources: SpikeResources,
  template: unknown,
  data: JsonValue,
): Promise<Rendered> {
  const chunks: Uint8Array[] = [];
  const document = await writeDocument(
    (chunk) => void chunks.push(chunk.slice()),
    template,
    data,
    await renderOptions(resources),
  );
  const pdf = new Uint8Array(await new Blob(chunks as Uint8Array<ArrayBuffer>[]).arrayBuffer());
  return { ...document, pdf };
}
