// The golden cases. Until templates render (0.11), each builds its page in code.
import type { DisplayList } from '../packages/display-list/src/index';
import { drawingPage } from './drawing-doc';
import { taffyPath } from './spike-layout';
import { layoutPage } from './spike-layout-doc';
import { readResources } from './spike-scripts';
import { scriptsPage, writePdf } from './spike-scripts-doc';

export interface GoldenCase {
  /** Also the folder name under tests/golden. */
  name: string;
  /** The page as a display list and as the PDF made from it. */
  build(): Promise<{ page: DisplayList; fonts: Uint8Array[]; pdf: Uint8Array }>;
}

const goldenCase = (
  name: string,
  page: (resources: Awaited<ReturnType<typeof readResources>>) => Promise<DisplayList>,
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

/** Compared between canvas and PDF only; they have no approved snapshots. */
export const CANVAS_CASES: GoldenCase[] = [
  ...CASES,
  goldenCase('drawing', async (resources) => drawingPage(resources.fonts)),
];
