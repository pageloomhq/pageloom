// The golden cases. Until templates render (0.11), each builds its page in code.
import type { PdfPage } from '../packages/pdf/src/index';
import { taffyPath } from './spike-layout';
import { layoutPage } from './spike-layout-doc';
import { readResources } from './spike-scripts';
import { scriptsPage, writePdf } from './spike-scripts-doc';

export interface GoldenCase {
  /** Also the folder name under tests/golden. */
  name: string;
  /** The page as drawing items and as the PDF made from them. */
  build(): Promise<{ page: PdfPage; fonts: Uint8Array[]; pdf: Uint8Array }>;
}

const goldenCase = (
  name: string,
  page: (resources: Awaited<ReturnType<typeof readResources>>) => Promise<PdfPage>,
): GoldenCase => ({
  name,
  async build() {
    const resources = await readResources();
    const built = await page(resources);
    return { page: built, fonts: resources.fonts, pdf: await writePdf(built, resources) };
  },
});

export const CASES: GoldenCase[] = [
  goldenCase('mixed-script', async (resources) => scriptsPage(resources.fonts)),
  goldenCase('stack-and-row', async (resources) =>
    layoutPage({ ...resources, taffy: await Bun.file(taffyPath()).bytes() }),
  ),
];
