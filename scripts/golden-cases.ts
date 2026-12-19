// The golden cases: the slice renders a template, and the spikes build their pages in code.
import { join } from 'node:path';
import { withStamp } from '../apps/worker/src/test-mark';
import type { DisplayList } from '../packages/display-list/src/index';
import { htmlToTemplate } from '../packages/html/src/index';
import { type PrintOptions, printTemplate } from '../packages/print/src/index';
import { allFontFiles, allFontOptions } from './all-fonts';
import { readAssets, readPdfs } from './assets';
import { drawingPage } from './drawing-doc';
import { readSlice } from './identity-check';
import { IMAGES, imagesPage, writeImagesPdf } from './images-doc';
import { CHEM_FORMULAS, mathPage, writeMathPdf } from './math-doc';
import { renderScripts } from './scripts-doc';
import { renderDocument, sliceOptions } from './slice-doc';
import { taffyPath } from './spike-layout';
import { layoutPage } from './spike-layout-doc';
import { readResources } from './spike-scripts';
import { FONT_FILES, scriptsPage, writePdf } from './spike-scripts-doc';
import { textBoxPage, textShrinkPage } from './text-box-doc';

export interface FontFile {
  /** The file's name in assets/fonts, which glyph runs refer to. */
  id: string;
  data: Uint8Array;
}

const spikeFonts = (fonts: Uint8Array[]): FontFile[] =>
  FONT_FILES.map((id, i) => ({ id, data: fonts[i] as Uint8Array }));

export interface GoldenCase {
  /** Also the folder name under tests/golden. */
  name: string;
  /** Pixels per point both sides of the canvas comparison are drawn at, if not the usual. */
  canvasScale?: number;
  /** The pages as display lists and as the PDF made from them, with what they use. */
  build(): Promise<{
    pages: DisplayList[];
    fonts: FontFile[];
    pdf: Uint8Array;
    images?: { id: string; data: Uint8Array }[];
  }>;
}

/** A case of one page, built in code. */
const goldenCase = (
  name: string,
  page: (resources: Awaited<ReturnType<typeof readResources>>) => Promise<DisplayList>,
  canvasScale?: number,
): GoldenCase => ({
  name,
  ...(canvasScale && { canvasScale }),
  async build() {
    const resources = await readResources();
    const built = await page(resources);
    const pdf = await writePdf(built, resources);
    return { pages: [built], fonts: spikeFonts(resources.fonts), pdf };
  },
});

const slice: GoldenCase = {
  name: 'slice',
  async build() {
    const resources = await readResources();
    const { template, data } = await readSlice();
    const options = await sliceOptions(resources);
    const { displayLists, pdf } = await renderDocument(options, template, data);
    return { pages: displayLists, fonts: spikeFonts(resources.fonts), pdf };
  },
};

/** A case rendered from the template and data in its folder, with every font. */
const folderCase = (
  name: string,
  now?: Date,
  canvasScale?: number,
  profile?: string,
): GoldenCase => ({
  name,
  ...(canvasScale && { canvasScale }),
  async build() {
    const folder = join(import.meta.dir, '../tests/golden', name);
    const read = (file: string) => Bun.file(join(folder, file)).json();
    const [template, data] = await Promise.all([read('template.json'), read('data.json')]);
    const assets = await readAssets(folder);
    const pdfs = await readPdfs(folder);
    const options = {
      ...(await allFontOptions(assets, pdfs)),
      ...(now && { now }),
      ...(profile && { profile }),
    };
    const { displayLists, pdf, images } = await renderDocument(options, template, data);
    const fonts = (await allFontFiles()).map(({ file, data }) => ({ id: file, data }));
    return { pages: displayLists, fonts, pdf, images };
  },
});

/**
 * Post-processing (adr/0148): a watermark placed by the worker, and a page of another PDF copied
 * before the document's own. A password is not shown: its keys are random for each file.
 */
const postProcessing: GoldenCase = {
  name: 'post-processing',
  async build() {
    const folder = join(import.meta.dir, '../tests/golden/invoice-values');
    const read = (file: string) => Bun.file(join(folder, file)).json();
    const [template, data] = await Promise.all([read('template.json'), read('data.json')]);
    const cover = new Uint8Array(
      await Bun.file(
        join(import.meta.dir, '../tests/golden/backgrounds/assets/form.pdf'),
      ).arrayBuffer(),
    );
    const stamped = withStamp(template, {
      text: 'COPY',
      opacity: 0.2,
      angle: -30,
      color: '#b91c1c',
    });
    const options = {
      ...(await allFontOptions(await readAssets(folder), [])),
      copied: { before: [cover], after: [] },
    };
    const { displayLists, pdf, images } = await renderDocument(options, stamped, data);
    const fonts = (await allFontFiles()).map(({ file, data }) => ({ id: file, data }));
    return { pages: displayLists, fonts, pdf, images };
  },
};

/** A page of the HTML corpus, `tests/corpus/html/<file>.html`, through the HTML renderer. */
const htmlCase = (file: string): GoldenCase => ({
  name: `html-${file}`,
  async build() {
    const path = join(import.meta.dir, '../tests/corpus/html', `${file}.html`);
    const { template } = htmlToTemplate(await Bun.file(path).text());
    const options = await allFontOptions(await readAssets(join(path, '..')), []);
    const { displayLists, pdf, images } = await renderDocument(options, template, {});
    const fonts = (await allFontFiles()).map(({ file, data }) => ({ id: file, data }));
    return { pages: displayLists, fonts, pdf, images };
  },
});

/** A print with the options given, laid out as `@pageloom/print` assembles it. */
const printCase = (
  file: string,
  options: Omit<PrintOptions, 'html'>,
  name = `print-${file}`,
): GoldenCase => ({
  name,
  async build() {
    const path = join(import.meta.dir, '../tests/corpus/print', `${file}.html`);
    const printed = printTemplate({ ...options, html: await Bun.file(path).text() });
    const own = Object.entries(printed.resolved.resources.images).map(([id, data]) => ({
      id,
      data,
    }));
    const { displayLists, pdf, images } = await renderDocument(
      await allFontOptions([...own, ...printed.images]),
      printed.template,
      {},
    );
    const fonts = (await allFontFiles()).map(({ file, data }) => ({ id: file, data }));
    return { pages: displayLists, fonts, pdf, images };
  },
});

/** Formulas, one per construct, laid out with the MATH table (adr/0115). */
const math: GoldenCase = {
  name: 'math-constructs',
  async build() {
    const { page, fonts } = await mathPage();
    return { pages: [page], fonts, pdf: await writeMathPdf(page, fonts) };
  },
};

/** Chemical equations through `\\ce{…}` (adr/0116). */
const chem: GoldenCase = {
  name: 'chem-reactions',
  async build() {
    const { page, fonts } = await mathPage(CHEM_FORMULAS);
    return { pages: [page], fonts, pdf: await writeMathPdf(page, fonts) };
  },
};

const images: GoldenCase = {
  name: 'images',
  async build() {
    return { pages: [imagesPage], fonts: [], pdf: await writeImagesPdf(), images: IMAGES };
  },
};

const scripts: GoldenCase = {
  name: 'scripts',
  // Many small glyphs, which the renderers place between pixels differently (adr/0016).
  canvasScale: 8,
  async build() {
    const { displayLists, fonts, pdf } = await renderScripts();
    return { pages: displayLists, fonts, pdf };
  },
};

export const CASES: GoldenCase[] = [
  goldenCase('mixed-script', async (resources) => scriptsPage(resources.fonts)),
  goldenCase('stack-and-row', async (resources) =>
    layoutPage({ ...resources, taffy: await Bun.file(taffyPath()).bytes() }),
  ),
  slice,
  scripts,
  images,
  folderCase('mixed-styles'),
  folderCase('decorations'),
  folderCase('super-sub'),
  folderCase('links'),
  // Cases from before profile 2 (adr/0061) keep their pages, which also shows that profile 1 has not changed.
  folderCase('link-blocks', undefined, undefined, '1'),
  folderCase('invoice-values'),
  folderCase('components'),
  folderCase('stacks'),
  folderCase('rules'),
  folderCase('key-values'),
  folderCase('canvas'),
  folderCase('shapes'),
  folderCase('qr'),
  folderCase('barcodes'),
  folderCase('linear-barcodes'),
  folderCase('image-blocks'),
  folderCase('inline-images'),
  folderCase('formulas'),
  folderCase('question-paper'),
  folderCase('backgrounds'),
  folderCase('page-sizes'),
  folderCase('page-margins'),
  folderCase('section-when'),
  folderCase('page-numbers'),
  folderCase('last-footer'),
  folderCase('linked-sections'),
  folderCase('page-layers'),
  folderCase('running-titles'),
  folderCase('table-columns'),
  folderCase('table-static'),
  folderCase('table-row-split'),
  folderCase('table-carry'),
  folderCase('table-groups'),
  folderCase('columns-resume', undefined, 8),
  folderCase('lists'),
  folderCase('captions'),
  folderCase('references'),
  folderCase('contents'),
  folderCase('footnotes'),
  htmlCase('certificate'),
  htmlCase('handbook'),
  htmlCase('invoice'),
  htmlCase('letter'),
  htmlCase('notice'),
  htmlCase('plans'),
  htmlCase('report'),
  htmlCase('statement'),
  htmlCase('ticket'),
  printCase('css-v2', {}),
  printCase('emoji', {}),
  printCase('footnotes', {}),
  printCase('bleed', {}),
  printCase('cmyk', { output: { color: 'cmyk' } }),
  printCase('math', { page: { size: 'A4', margins: '20mm' } }),
  printCase('mathml', { page: { size: 'A4', margins: '20mm' } }),
  printCase('minutes', {
    page: { size: 'A5', margins: { top: '22mm', right: '16mm', bottom: '20mm', left: '16mm' } },
    header: {
      html: '<div class="h"><span class="title"></span><span class="right">{{club}}</span></div>',
      css: '.h { display: flex; color: #5b6472; border-bottom: 0.5pt solid #c9ced8; padding-bottom: 2pt } .h span { flex: 1 } .right { text-align: right }',
      distance: '10mm',
    },
    footer: {
      html: '<p class="f">Page <span class="pageNumber"></span> of <span class="totalPages"></span></p>',
      css: '.f { text-align: center; margin: 0 }',
      distance: '8mm',
    },
    metadata: { title: 'Annual meeting 2027' },
    variables: { club: 'Harbour Lane Print Co-op' },
  }),
  printCase(
    'minutes',
    {
      page: { size: 'A6', margins: { top: '16mm', right: '10mm', bottom: '16mm', left: '10mm' } },
      css: 'body { font-size: 8.5pt } h1 { font-size: 13pt } h2 { font-size: 10pt } th, td { padding: 2pt 3pt }',
      header: {
        html: '<p class="h">{{club}} · <span class="title"></span></p>',
        css: '.h { margin: 0; color: #5b6472; font-size: 7.5pt; text-align: right }',
        distance: '6mm',
      },
      footer: {
        html: '<p class="f">Page <span class="pageNumber"></span> of <span class="totalPages"></span></p>',
        css: '.f { margin: 0; font-size: 7.5pt; text-align: right }',
        distance: '6mm',
      },
      firstPage: { header: null },
      evenPages: {
        footer: {
          html: '<p class="f">Page <span class="pageNumber"></span> of <span class="totalPages"></span></p>',
          css: '.f { margin: 0; font-size: 7.5pt; text-align: left }',
        },
      },
      lastPage: {
        footer: {
          html: '<p class="f">End of the minutes, page <span class="pageNumber"></span></p>',
          css: '.f { margin: 0; font-size: 7.5pt; text-align: center; color: #1f3a93 }',
        },
      },
      metadata: { title: 'Annual meeting 2027' },
      variables: { club: 'Harbour Lane Print Co-op' },
    },
    'print-variants',
  ),
  printCase(
    'minutes',
    {
      page: { size: 'A6', margins: { top: '14mm', right: '10mm', bottom: '14mm', left: '10mm' } },
      css: 'body { font-size: 8.5pt } h1 { font-size: 13pt } h2 { font-size: 10pt } th, td { padding: 2pt 3pt }',
      toc: { enabled: true, levels: [1, 2], title: 'Contents' },
      footer: {
        html: '<p class="f">Page <span class="pageNumber"></span></p>',
        css: '.f { margin: 0; font-size: 7.5pt; text-align: center }',
        distance: '6mm',
      },
    },
    'print-toc',
  ),
  printCase(
    'minutes',
    {
      page: { size: 'A6', margins: { top: '14mm', right: '10mm', bottom: '14mm', left: '10mm' } },
      css: 'body { font-size: 8.5pt } h1 { font-size: 13pt } h2 { font-size: 10pt } th, td { padding: 2pt 3pt }',
      watermark: { text: 'DRAFT', opacity: 0.45 },
    },
    'print-watermark',
  ),
  printCase(
    'minutes',
    {
      page: { size: 'A6', margins: { top: '14mm', right: '10mm', bottom: '14mm', left: '10mm' } },
      css: 'body { font-size: 8.5pt } h1 { font-size: 13pt } h2 { font-size: 10pt } th, td { padding: 2pt 3pt }',
      watermark: { image: 'asset:logo', opacity: 0.45, angle: -30 },
      resources: {
        images: {
          logo: await Bun.file(
            join(import.meta.dir, '../tests/corpus/html/assets/logo.png'),
          ).bytes(),
        },
      },
    },
    'print-watermark-image',
  ),
  folderCase('paragraph-split'),
  folderCase('keep-with-next'),
  folderCase('page-breaks'),
  folderCase('anchors'),
  folderCase('receipt'),
  // Small text in many cells differs only in how edges are smoothed.
  folderCase('rows-grids', undefined, 8),
  // Its small text on a first page differs only in how edges are smoothed.
  folderCase('repeat-orders', undefined, 8),
  folderCase('spacing'),
  folderCase('tabs'),
  folderCase('tabs-aligned'),
  folderCase('hyphenation', undefined, undefined, '1'),
  folderCase('break'),
  folderCase('now', new Date('2026-01-05T20:30:00Z')),
  goldenCase('text-box', async (resources) => textBoxPage(resources.fonts)),
  // Its smallest text is lost between pixels at the usual scale.
  goldenCase('text-shrink', async (resources) => textShrinkPage(resources.fonts), 8),
  math,
  chem,
  postProcessing,
];

/** Compared between canvas and PDF only; they have no approved snapshots. */
// The canvas shows a grey sheet where another PDF is (adr/0054), so a background is not compared.
export const CANVAS_CASES: GoldenCase[] = [
  // The canvas shows the trim box, without the bleed and marks a printer gets (adr/0129).
  // It shows inks by the plain conversion, where a reader uses a colour profile (adr/0130).
  // Copied pages are another file's, shown as a grey sheet like a background.
  ...CASES.filter(
    ({ name }) => !['backgrounds', 'print-bleed', 'print-cmyk', 'post-processing'].includes(name),
  ),
  goldenCase('drawing', async (resources) => drawingPage(resources.fonts)),
];
