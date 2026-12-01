// Compares the canvas backend in Chromium with mupdf's rendering of the PDF.
// bun run check:canvas [--report]
import { join } from 'node:path';
import type { PdfPage } from '../packages/pdf/src/index';
import { withPage } from '../packages/testing/src/browser';
import { type Comparison, compareRasters } from '../packages/testing/src/compare';
import { decodePng, downsample, encodePng } from '../packages/testing/src/image';
import { rasterizePdf } from '../packages/testing/src/raster';
import { CASES } from './golden-cases';
import { fontPath, wasmPath } from './spike-scripts';
import { FONT_FILES } from './spike-scripts-doc';

const root = join(import.meta.dir, '..');

// Both sides are drawn at twice the compared size and scaled down, which evens out the different
// ways the two renderers smooth edges and place glyphs between pixels (adr/0011).
const SCALE = 4;
const FACTOR = 2;
// How far apart two pixel colours may be, from 0 to 1.
export const OPTIONS = { threshold: 0.3 };
// The most differing pixels allowed in any 16 pixel tile.
export const TILE_LIMIT = 4;
// The most the average colour of a tile may differ, in levels of 255.
export const COLOUR_LIMIT = 6;

export const matches = (result: Comparison) =>
  result.worstTile <= TILE_LIMIT && result.worstColour <= COLOUR_LIMIT;

/** The page with one visible glyph moved by `distance` points: a difference to be caught. */
export function moveGlyph(page: PdfPage, distance: number, pick: number): PdfPage {
  const copy = structuredClone(page);
  const glyphs = copy.items.flatMap((item) =>
    item.type === 'text' ? item.glyphs.filter((glyph) => glyph.text?.trim()) : [],
  );
  const glyph = glyphs[Math.floor(pick * (glyphs.length - 1))];
  if (!glyph) throw new Error('the page has no text to move');
  glyph.x += distance;
  return copy;
}

async function bundle(): Promise<string> {
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, 'canvas-check-browser.ts')],
    target: 'browser',
    format: 'esm',
    // harfbuzzjs imports it only when it runs on Node.
    external: ['module'],
  });
  const [output] = build.outputs;
  if (!build.success || !output) throw new AggregateError(build.logs, 'browser build failed');
  return output.text();
}

/** The page with its rectangles, or else its text, in a slightly different colour. */
export function tint(page: PdfPage): PdfPage {
  const copy = structuredClone(page);
  const rects = copy.items.filter((item) => item.type === 'rect');
  for (const item of rects.length > 0 ? rects : copy.items) {
    item.fill = item.fill.map((part) =>
      part > 0.5 ? part - TINT : part + TINT,
    ) as typeof item.fill;
  }
  return copy;
}
// 40 levels of 255. Thin text covers little of a tile, so smaller changes to it can pass.
const TINT = 40 / 255;

// Where in the text the moved glyph is taken from, from the first (0) to the last (1).
const PICKS = Array.from({ length: 11 }, (_, i) => i / 10);

const measured = ({ differing, worstTile, worstColour }: Comparison) =>
  `${differing} pixels differ, worst tile ${worstTile}, worst colour ${worstColour.toFixed(2)}`;

async function main(report: boolean): Promise<number> {
  const files = new Map([
    [
      '/',
      { type: 'text/html', body: '<!doctype html><script type="module" src="/app.js"></script>' },
    ],
    ['/app.js', { type: 'text/javascript', body: await bundle() }],
    [
      '/harfbuzz.wasm',
      { type: 'application/wasm', body: await Bun.file(wasmPath('harfbuzz.wasm')).bytes() },
    ],
  ]);
  for (const id of FONT_FILES) {
    files.set(`/fonts/${id}`, { type: 'font/ttf', body: await Bun.file(fontPath(id)).bytes() });
  }

  return withPage(files, async (tab) => {
    await tab.waitForFunction('typeof window.drawPageloomPage === "function"');
    const canvas = async (page: PdfPage) => {
      const url = await tab.evaluate(
        ([p, scale, ids]) =>
          (
            window as unknown as { drawPageloomPage: (...a: unknown[]) => Promise<string> }
          ).drawPageloomPage(p, scale, ids),
        [page, SCALE, FONT_FILES] as const,
      );
      const png = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
      return downsample(decodePng(png), FACTOR);
    };

    let failed = false;
    for (const golden of CASES) {
      const { page, pdf } = await golden.build();
      const [rendered] = rasterizePdf(pdf, SCALE);
      if (!rendered) throw new Error(`${golden.name}: the PDF has no page`);
      const expected = downsample(rendered, FACTOR);
      const actual = await canvas(page);
      const result = compareRasters(expected, actual, OPTIONS);
      console.log(`${matches(result) ? '✓' : '✗'} ${golden.name}: ${measured(result)}`);

      const output = join(root, 'out/canvas', golden.name);
      await Bun.write(join(output, 'pdf.png'), encodePng(expected));
      await Bun.write(join(output, 'canvas.png'), encodePng(actual));
      if (result.diff) await Bun.write(join(output, 'diff.png'), encodePng(result.diff));
      failed ||= !matches(result);

      // The check proves it can fail, on a glyph a point out of place and on a wrong colour.
      const wrong: [string, PdfPage][] = [
        ...PICKS.map((pick): [string, PdfPage] => [
          `a glyph moved by 1 pt (${pick})`,
          moveGlyph(page, 1, pick),
        ]),
        ['a wrong colour', tint(page)],
      ];
      for (const [change, other] of wrong) {
        const comparison = compareRasters(expected, await canvas(other), OPTIONS);
        if (report) console.log(`  ${change}: ${measured(comparison)}`);
        if (matches(comparison)) {
          console.log(`✗ ${golden.name}: ${change} went unnoticed`);
          failed = true;
        }
      }
    }
    return failed ? 1 : 0;
  });
}

if (import.meta.main) process.exit(await main(process.argv.includes('--report')));
