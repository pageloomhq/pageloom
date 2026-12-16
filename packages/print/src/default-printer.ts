// The printer the server entry shares (adr/0098): the subsetter and the Noto fallbacks read from disk once.
// Server only: `printHtml`, the worker pool and each worker use it.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { notoFontsFromDisk } from '@pageloom/print-fonts-noto/server';
import { createPrinter, type Printer } from './printer';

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
