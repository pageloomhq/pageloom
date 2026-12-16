// Checks that `<pageloom-preview>` shows a print as its PDF does: each page drawn in Chromium by the
// element is compared with mupdf's rendering of the PDF, with the canvas check's limits (adr/0112).
// bun run check:preview
import { encodeDisplayList } from '../packages/display-list/src/index';
import type { PrintOptions } from '../packages/print/src/index';
import { defaultPrinter } from '../packages/print/src/server';
import { withPage } from '../packages/testing/src/browser';
import { compareRasters } from '../packages/testing/src/compare';
import { decodePng, downsample, encodePng } from '../packages/testing/src/image';
import { rasterizePdf } from '../packages/testing/src/raster';
import { matches, OPTIONS } from './canvas-check';
import { wasmPath } from './spike-scripts';

// Drawn at six pixels per point and compared at two, as the canvas check does (adr/0013).
const SCALE = 6;
const COMPARED = 2;
// A 4 by 4 picture of four coloured squares.
const square = new Uint8Array(4 * 4 * 4).map((_, i) => {
  const pixel = i >> 2;
  const quarter = ((pixel >> 3) << 1) | ((pixel & 3) >> 1);
  return (
    [
      [214, 69, 65, 255],
      [66, 133, 244, 255],
      [52, 168, 83, 255],
      [251, 188, 5, 255],
    ][quarter]?.[i & 3] ?? 0
  );
});
const PICTURE = Buffer.from(encodePng({ width: 4, height: 4, data: square })).toString('base64');

const CASES: [string, PrintOptions][] = [
  [
    'minutes',
    {
      html: await Bun.file(new URL('../tests/corpus/print/minutes.html', import.meta.url)).text(),
      page: { size: 'A5' },
      footer: {
        html: '<p style="text-align:center;margin:0">Page <span class="pageNumber"></span></p>',
      },
      watermark: { text: 'DRAFT', opacity: 0.15 },
    },
  ],
  [
    'scripts and an image',
    {
      html: `<h1>Preview</h1><p>Latin, ไทย, العربية, हिन्दी</p><img src="data:image/png;base64,${PICTURE}" style="width:120pt;height:120pt">`,
      page: { size: 'A6' },
    },
  ],
];

async function bundle(): Promise<string> {
  const build = await Bun.build({
    entrypoints: [new URL('./preview-check-browser.ts', import.meta.url).pathname],
    target: 'browser',
    format: 'esm',
    external: ['module'],
  });
  const [output] = build.outputs;
  if (!build.success || !output) throw new AggregateError(build.logs, 'browser build failed');
  return output.text();
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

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

const printer = await defaultPrinter();
const failed = await withPage(files, async (tab) => {
  await tab.waitForFunction('typeof window.showPageloomPreview === "function"');
  let failures = 0;
  for (const [name, options] of CASES) {
    const layout = await printer.layout(options);
    const { pdf, pages } = await printer.print(options);
    if (layout.pages.length !== pages)
      throw new Error(`${name}: ${layout.pages.length} pages, PDF ${pages}`);
    const sent = {
      pages: layout.pages.map((page) => base64(encodeDisplayList(page))),
      fonts: layout.fonts.map(({ id, data }) => [id, base64(data)]),
      images: layout.images.map(({ id, data }) => [id, base64(data)]),
    };
    const urls = await tab.evaluate(
      ([sent, zoom]) =>
        (
          window as unknown as { showPageloomPreview: (s: unknown, z: number) => Promise<string[]> }
        ).showPageloomPreview(sent, zoom),
      [sent, (SCALE * 3) / 4] as const,
    );
    const expected = rasterizePdf(pdf, SCALE);
    for (const [index, url] of urls.entries()) {
      const actual = downsample(
        decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')),
        SCALE / COMPARED,
      );
      const reference = expected[index];
      if (!reference) throw new Error(`${name}: no PDF page ${index + 1}`);
      const result = compareRasters(downsample(reference, SCALE / COMPARED), actual, OPTIONS);
      const ok = matches(result);
      if (!ok) failures++;
      console.log(
        `${ok ? 'ok  ' : 'FAIL'} ${name} page ${index + 1}: worst tile ${result.worstTile}, worst colour ${result.worstColour.toFixed(2)}`,
      );
    }
  }
  return failures;
});
if (failed > 0) {
  console.error(`check:preview: ${failed} pages differ from the PDF`);
  process.exit(1);
}
console.log('check:preview: the preview matches the PDF');
