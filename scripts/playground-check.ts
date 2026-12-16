// Opens the built playground in Chromium: the sample must lay out and draw, and "Download PDF" must give
// the same bytes as printing the same options with Bun (adr/0113). bun run check:playground
import { join } from 'node:path';
import { defaultPrinter } from '../packages/print/src/server';
import { type ServedFile, withPage } from '../packages/testing/src/browser';
import { buildPlayground } from './build-playground';

const TYPES: Record<string, string> = {
  html: 'text/html',
  js: 'text/javascript',
  wasm: 'application/wasm',
  ttf: 'font/ttf',
  txt: 'text/plain',
};

const dir = await buildPlayground();
const files = new Map<string, ServedFile>();
for (const name of new Bun.Glob('**/*').scanSync(dir)) {
  const body = await Bun.file(join(dir, name)).bytes();
  files.set(`/${name}`, {
    type: TYPES[name.split('.').pop() ?? ''] ?? 'application/octet-stream',
    body,
  });
}
files.set('/', files.get('/index.html') as ServedFile);

interface Playground {
  rendered: Promise<void>;
  options(): unknown;
  downloadPdf(): Promise<{ hash: string; bytes: number }>;
}

const result = await withPage(files, async (tab) => {
  await tab.waitForFunction('window.playground !== undefined', undefined, { timeout: 60_000 });
  await tab.evaluate(() => (window as unknown as { playground: Playground }).playground.rendered);
  const pages = await tab.evaluate(
    () =>
      document.querySelector('pageloom-preview')?.shadowRoot?.querySelectorAll('canvas').length ??
      0,
  );
  const status = await tab.textContent('#status');
  const options = await tab.evaluate(() =>
    (window as unknown as { playground: Playground }).playground.options(),
  );
  const pdf = await tab.evaluate(() =>
    (window as unknown as { playground: Playground }).playground.downloadPdf(),
  );
  return { pages, status, options, pdf };
});

const expected = await (await defaultPrinter()).print(result.options as never);
if (result.pages < 1) throw new Error(`the preview drew no pages (${result.status})`);
if (result.pdf.hash !== expected.hash) {
  throw new Error(`the browser PDF differs from Bun's: ${result.pdf.hash} ${expected.hash}`);
}
console.log(
  `check:playground: ${result.pages} page(s) drawn, "${result.status}"; browser PDF matches Bun (${expected.hash.slice(0, 12)})`,
);
