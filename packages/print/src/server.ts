// The server entry (Bun and Node): plain `printHtml`, with the subsetter and the Noto fallbacks read from
// disk once (adr/0098). Portable hosts use `createPrinter` with their own copies instead.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { notoFontsFromDisk } from '@pageloom/print-fonts-noto/server';
import type { PrintOptions } from './options';
import { createPrinter, type Printer, type PrintResult } from './printer';

let shared: Promise<Printer> | undefined;

/** The printer `printHtml` uses: made on first use, then kept with its caches. */
export function defaultPrinter(): Promise<Printer> {
  shared ??= (async () => {
    const path = createRequire(import.meta.url).resolve('harfbuzzjs/dist/harfbuzz-subset.wasm');
    const subsetter = new Uint8Array(await readFile(path));
    return createPrinter({ subsetter, fallbacks: notoFontsFromDisk() });
  })();
  // A failed start is tried again next time.
  shared.catch(() => {
    shared = undefined;
  });
  return shared;
}

/** Prints HTML to PDF with the built-in Noto fonts. */
export async function printHtml(options: PrintOptions): Promise<PrintResult> {
  return (await defaultPrinter()).print(options);
}
