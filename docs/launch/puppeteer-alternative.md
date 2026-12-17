# A Puppeteer alternative for PDFs

Many teams run Puppeteer or Playwright only to turn HTML into PDF. That means shipping a browser, keeping it
patched, and running a pool of processes that each take hundreds of megabytes. `@pageloom/print` prints the
same kind of HTML with its own layout engine, in a library you call like any other.

## When to switch

Switch if your documents are templates you control: invoices, statements, reports, letters, tickets,
certificates. Stay on a browser if a page needs JavaScript to render, or you print arbitrary websites.

## What changes

| | Puppeteer `page.pdf()` | `@pageloom/print` |
|---|---|---|
| Runtime | A Chromium process per worker | A library call; worker threads for batches |
| Memory (our corpus, peak) | 876 to 928 MB | 162 to 256 MB |
| Cold start (one document) | 636 to 752 ms | 403 to 699 ms |
| Warm print (one document) | 21 to 37 ms | 61 to 189 ms |
| Same input, same bytes | No (dates in the file) | Yes |
| Tagged PDF, PDF/A | Tags only, no PDF/A | PDF/UA tags, PDF/A-2b and 3b |
| JavaScript in pages | Runs | Never runs |
| CSS coverage | The whole web platform | A print-focused subset, every gap reported |

Numbers are from [our benchmark](../benchmarks/browser-comparison.md): 9 documents on one 4-core machine,
neither side tuned. A warm browser is faster per document today; Pageloom wins on start-up, memory and
reproducible output. Run `bun run compare:browser` to check on your own machine.

## Moving your code

Your `page.pdf()` options and header and footer templates carry over:

```ts
import { fromPuppeteerOptions } from '@pageloom/print';
import { printHtml } from '@pageloom/print/server';

const { pdf } = await printHtml({ html, ...fromPuppeteerOptions(puppeteerPdfOptions) });
```

The CLI takes them too: `pageloom-print in.html -o out.pdf --puppeteer-options pdf.json`. See
[MIGRATING.md](../../packages/print/MIGRATING.md) for the full mapping and what differs.
