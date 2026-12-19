// Fails when the studio build grows past its size budgets (build item 4.1; docs/design/editor.md,
// "Loading": size budgets in CI, Brotli). Run after `vite build`: bun scripts/size-budget.ts
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

/** Brotli kilobytes. The entry is what a first visit downloads before the studio is usable. */
export const SIZE_BUDGETS = {
  entry: 150,
  css: 15,
  /** Each lazy route chunk. */
  route: 60,
  /** The engine worker's code (its WebAssembly and fonts are counted apart). */
  worker: 600,
  wasm: 250,
  /** The HTML converter, loaded on the first paste of HTML from another program. */
  paste: 90,
} as const;

type Kind = keyof typeof SIZE_BUDGETS;

const dist = join(import.meta.dirname, '../dist');
const assets = join(dist, 'assets');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entry = html.match(/src="\/assets\/([^"]+\.js)"/)?.[1];

function kindOf(file: string): Kind | null {
  if (file.endsWith('.css')) return 'css';
  if (file.endsWith('.wasm')) return 'wasm';
  if (!file.endsWith('.js')) return null;
  if (file === entry) return 'entry';
  if (file.startsWith('html-paste-')) return 'paste';
  return file.startsWith('worker-') ? 'worker' : 'route';
}

const brotli = (bytes: Buffer) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length / 1024;

let failed = false;
const rows: string[] = [];
for (const file of readdirSync(assets).sort()) {
  const kind = kindOf(file);
  if (!kind) continue;
  const size = brotli(readFileSync(join(assets, file)));
  const budget = SIZE_BUDGETS[kind];
  const over = size > budget;
  failed ||= over;
  rows.push(
    `${over ? 'OVER' : 'ok  '} ${kind.padEnd(6)} ${size.toFixed(1).padStart(7)} KB / ${budget} KB  ${file}`,
  );
}
console.log(rows.join('\n'));
if (!entry) {
  console.error('No entry script found in dist/index.html.');
  process.exit(1);
}
if (failed) {
  console.error('The studio build is over its size budget (apps/web/scripts/size-budget.ts).');
  process.exit(1);
}
