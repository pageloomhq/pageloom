/// <reference lib="webworker" />
// The playground's print worker: a printer with the Noto fonts, fetched beside the page when a print
// first needs each one. Layouts for the preview and PDFs for download are made here, off the page.
import { createPrinter, PrintError, type Printer } from '@pageloom/print';
import { notoFonts } from '@pageloom/print-fonts-noto';
import type { Reply, Request } from './protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;

async function bytes(path: string): Promise<Uint8Array> {
  const response = await fetch(new URL(path, scope.location.href));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

let printer: Promise<Printer> | undefined;
const ready = () => {
  printer ??= bytes('harfbuzz-subset.wasm').then((subsetter) =>
    createPrinter({ subsetter, fallbacks: notoFonts((file) => bytes(`fonts/${file}`)) }),
  );
  return printer;
};

scope.onmessage = async ({ data }: MessageEvent<Request>) => {
  let reply: Reply;
  try {
    const started = performance.now();
    const made = await ready();
    if (data.kind === 'layout') {
      const layout = await made.layout(data.options);
      reply = { id: data.id, ok: true, kind: 'layout', layout, ms: performance.now() - started };
    } else {
      const { pdf, hash, warnings } = await made.print(data.options);
      reply = { id: data.id, ok: true, kind: 'print', pdf, hash, warnings };
    }
  } catch (error) {
    const code = error instanceof PrintError ? error.code : 'playground.error';
    reply = { id: data.id, ok: false, error: { code, message: String((error as Error).message) } };
  }
  scope.postMessage(reply);
};

// The engine's modules wait for HarfBuzz before this runs; messages sent earlier would be lost, so the page
// waits for this one.
scope.postMessage({ id: -1, started: true });
