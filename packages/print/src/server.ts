// The server entry (Bun and Node): plain `printHtml`, with the subsetter and the Noto fallbacks read from
// disk once (adr/0098). Portable hosts use `createPrinter` with their own copies instead.

import { defaultPrinter } from './default-printer';
import type { PrintOptions } from './options';
import type {
  MergeOptions,
  MergeResult,
  PrintResult,
  PrintSink,
  PrintStream,
  PrintSummary,
} from './printer';

export { defaultPrinter } from './default-printer';
export {
  createPrintHandler,
  createPrintServer,
  type PrintHandler,
  type PrintServerOptions,
} from './http';
export {
  createPrintPool,
  type PrintManyOptions,
  type PrintManyResult,
  type PrintPool,
  type PrintPoolOptions,
  printMany,
} from './pool';

/** Prints HTML to PDF with the built-in Noto fonts. */
export async function printHtml(options: PrintOptions): Promise<PrintResult> {
  return (await defaultPrinter()).print(options);
}

/** One PDF of the pages of `files`, in order, copied as they are (adr/0104). */
export async function mergePdfs(
  files: readonly Uint8Array[],
  options?: MergeOptions,
): Promise<MergeResult> {
  return (await defaultPrinter()).merge(files, options);
}

/** Prints HTML to `sink` as pages are written, with flat memory. */
export async function printHtmlTo(options: PrintOptions, sink: PrintSink): Promise<PrintSummary> {
  return (await defaultPrinter()).printTo(options, sink);
}

/** Prints HTML as a web stream; the summary settles when the stream ends. */
export function printHtmlStream(options: PrintOptions): PrintStream {
  let summary!: Promise<PrintSummary>;
  const ready = defaultPrinter().then((printer) => {
    const printed = printer.printStream(options);
    summary = printed.summary;
    return printed;
  });
  const reader = ready.then(({ stream }) => stream.getReader());
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await (await reader).read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel(reason) {
      await (await reader).cancel(reason);
    },
  });
  const settled = ready.then(() => summary);
  settled.catch(() => {});
  return { stream, summary: settled };
}
