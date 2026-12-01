// Renders the same documents in Bun and in Chromium and fails unless every byte is the same.
// bun run check:identity
import { join } from 'node:path';
import { type ServedFile, withPage } from '../packages/testing/src/browser';
import { differences, digests, type Slice } from './identity-doc';
import { taffyPath } from './spike-layout';
import { fontPath, readResources, wasmPath } from './spike-scripts';
import { FONT_FILES } from './spike-scripts-doc';

const root = join(import.meta.dir, '..');

export async function readSlice(): Promise<Slice> {
  const read = (file: string) => Bun.file(join(root, 'tests/golden/slice', file)).json();
  return { template: await read('template.json'), data: await read('data.json') };
}

export async function bundle(): Promise<string> {
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, 'identity-check-browser.ts')],
    target: 'browser',
    format: 'esm',
    // harfbuzzjs imports it only when it runs on Node.
    external: ['module'],
  });
  const [output] = build.outputs;
  if (!build.success || !output) throw new AggregateError(build.logs, 'browser build failed');
  return output.text();
}

async function main(): Promise<number> {
  const slice = await readSlice();
  const wasm = async (path: string) => ({
    type: 'application/wasm',
    body: await Bun.file(path).bytes(),
  });
  const files = new Map<string, ServedFile>([
    [
      '/',
      { type: 'text/html', body: '<!doctype html><script type="module" src="/app.js"></script>' },
    ],
    ['/app.js', { type: 'text/javascript', body: await bundle() }],
    ['/slice.json', { type: 'application/json', body: JSON.stringify(slice) }],
    ['/harfbuzz.wasm', await wasm(wasmPath('harfbuzz.wasm'))],
    ['/harfbuzz-subset.wasm', await wasm(wasmPath('harfbuzz-subset.wasm'))],
    ['/taffy.wasm', await wasm(taffyPath())],
  ]);
  for (const id of FONT_FILES) {
    files.set(`/fonts/${id}`, { type: 'font/ttf', body: await Bun.file(fontPath(id)).bytes() });
  }

  const browser = await withPage(files, async (tab) => {
    await tab.waitForFunction('typeof window.pageloomDigests === "function"');
    return tab.evaluate(() =>
      (
        window as unknown as { pageloomDigests: () => Promise<Record<string, string>> }
      ).pageloomDigests(),
    );
  });
  const taffy = await Bun.file(taffyPath()).bytes();
  const bun = await digests({ ...(await readResources()), taffy }, slice);

  const different = differences(bun, browser);
  for (const name of Object.keys(bun)) {
    console.log(`${different.includes(name) ? '✗' : '✓'} ${name}: ${bun[name]}`);
  }
  for (const name of different) {
    console.log(`✗ ${name}: Bun ${bun[name]}, browser ${browser[name]}`);
  }
  return different.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exit(await main());
