// The golden cases: the slice renders a template, and the spikes build their pages in code.
import type { DisplayList } from '../packages/display-list/src/index';
import { drawingPage } from './drawing-doc';
import { readSlice } from './identity-check';
import { renderDocument } from './slice-doc';
import { taffyPath } from './spike-layout';
import { layoutPage } from './spike-layout-doc';
import { readResources } from './spike-scripts';
import { scriptsPage, writePdf } from './spike-scripts-doc';

export interface GoldenCase {
  /** Also the folder name under tests/golden. */
  name: string;
  /** The pages as display lists and as the PDF made from them. */
  build(): Promise<{ pages: DisplayList[]; fonts: Uint8Array[]; pdf: Uint8Array }>;
}

/** A case of one page, built in code. */
const goldenCase = (
  name: string,
  page: (resources: Awaited<ReturnType<typeof readResources>>) => Promise<DisplayList>,
): GoldenCase => ({
  name,
  async build() {
    const resources = await readResources();
    const built = await page(resources);
    return { pages: [built], fonts: resources.fonts, pdf: await writePdf(built, resources) };
  },
});

const slice: GoldenCase = {
  name: 'slice',
  async build() {
    const resources = await readResources();
    const { template, data } = await readSlice();
    const { displayLists, pdf } = await renderDocument(resources, template, data);
    return { pages: displayLists, fonts: resources.fonts, pdf };
  },
};

export const CASES: GoldenCase[] = [
  goldenCase('mixed-script', async (resources) => scriptsPage(resources.fonts)),
  goldenCase('stack-and-row', async (resources) =>
    layoutPage({ ...resources, taffy: await Bun.file(taffyPath()).bytes() }),
  ),
  slice,
];

/** Compared between canvas and PDF only; they have no approved snapshots. */
export const CANVAS_CASES: GoldenCase[] = [
  ...CASES,
  goldenCase('drawing', async (resources) => drawingPage(resources.fonts)),
];
