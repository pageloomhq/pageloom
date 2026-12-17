# HTML to PDF without Chrome

`@pageloom/print` turns HTML and print CSS into PDF with no browser installed: no Chromium download, no
sandbox flags, no `--no-sandbox` in containers.

```sh
npm install @pageloom/print
npx pageloom-print invoice.html -o invoice.pdf --size A4 --footer footer.html
```

```ts
import { printHtml } from '@pageloom/print/server';
const { pdf, warnings } = await printHtml({ html, page: { size: 'A4', margins: '20mm' } });
```

## Why it is different

- **Its own engine.** Layout, line breaking and pagination are done by the Pageloom engine in TypeScript,
  with HarfBuzz for shaping, so Arabic, Indic and Thai text shape correctly.
- **Made for print.** `@page` rules, margin boxes, running headers, `target-counter()` for "see page 4",
  leaders for tables of contents, footnotes, repeated table headers, orphans and widows.
- **Deterministic.** The creation date comes from your options, never the clock, so the same input always
  gives the same bytes; easy to cache and to test against a stored file.
- **Accessible and archival.** Tagged PDF by default; PDF/A-2b and 3b on request, checked with veraPDF in
  our [conformance results](../conformance/results.md).
- **Safe with untrusted HTML.** No scripts run, nothing is fetched unless you pass a `fetch`, and limits stop
  oversized documents with a clear error.
- **Honest about gaps.** Anything it cannot do comes back in `warnings`, instead of a silently different page.

## Where it runs

Node 22+ and Bun; a `Request → Response` handler for Deno or `Bun.serve`; a CLI; a Docker image with an HTTP API and
OpenAPI description.

## What it does not do

Run JavaScript, render live websites, iframes, animations or interactive forms.
