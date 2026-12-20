# @pageloom/print

HTML to PDF without a browser. The HTML is laid out by the Pageloom engine (TypeScript, HarfBuzz shaping),
so the same input gives the same bytes every time. Status: preparing 1.0, not yet published (`docs/specs/print-package.md`).

## Quick start (Bun or Node)

```ts
import { printHtml } from '@pageloom/print/server';

const { pdf, pages, warnings } = await printHtml({
  html: '<h1>Invoice INV-2041</h1><p>Total: 42.00</p>',
  page: { size: 'A4', margins: { top: '30mm', right: '18mm', bottom: '22mm', left: '18mm' } },
  footer: { html: 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>' },
  metadata: { title: 'Invoice INV-2041', language: 'en' },
});
```

`printHtml` keeps one printer with its font caches between calls. The built-in fonts are Noto Sans (Latin,
Greek, Cyrillic) with Noto fallbacks for Arabic, Hebrew, Indic, South-East Asian and other scripts, loaded only
when a document uses them.

## Command line

```sh
pageloom-print in.html -o out.pdf --size A5 --margin "30mm 18mm" --header h.html --footer f.html
```

Also `--options print.json` (flags win), `--css`, `--font`, `--asset name=file`, `--title`, `--lang`, `-q`.
Exit codes: 0 printed, 1 the print failed (the error code is shown), 2 usage.

## Streaming

```ts
import { printHtmlStream, printHtmlTo } from '@pageloom/print/server';

const { stream, summary } = printHtmlStream({ html }); // a web ReadableStream, read at your pace
await printHtmlTo({ html }, (chunk) => file.write(chunk)); // or any sink; return a promise to hold back
```

Nothing is sent until the document is laid out and within `limits.maxPages`, so a refused document never
leaves a half-written file.

## Batches

```ts
import { printMany } from '@pageloom/print/server';

const results = await printMany(jobs, { concurrency: 4 }); // in job order: { ok, result } or { ok, error }
```

Jobs print on worker threads, each with its own fonts loaded once; the bytes match `printHtml`. For a long-lived
server, `createPrintPool({ size })` keeps the workers; call `close()` when done. Jobs with `helpers` or an
image `fetch` print on the calling thread, since functions cannot cross to a worker.

## HTTP server and Docker

```sh
PAGELOOM_PRINT_TOKEN=change-me bunx @pageloom/print serve --port 3000
curl -H 'authorization: Bearer change-me' -H 'content-type: text/html' --data '<h1>Hi</h1>' \
  http://127.0.0.1:3000/v1/print -o hi.pdf
```

`POST /v1/print` takes JSON print options (or bare HTML) and returns the PDF; `GET /health`, `GET /metrics`
and `GET /openapi.json` are there too. In code, `createPrintServer({ token })` returns a `node:http` server and
`createPrintHandler()` a `Request → Response` handler for `Bun.serve` or Deno. `docker/print-server` in the
repository builds the same server as an image.

The server checks the token, the route and its load from the headers before it reads a body, and stops
reading a body at `maxBodyBytes`. A request's `limits` can only lower the server's own `limits` (default 1,000
pages, 10 MB of HTML, 30 s). A print that passes `limits.timeoutMs` fails with `render.timeout`; on a pool,
a worker stuck past it is replaced. Each worker's heap is capped by `workerMemoryMb` (default 2048).

## Any runtime (workers, browsers)

The main entry has no `node:*` imports. Pass the subsetter and fonts yourself:

```ts
import { createPrinter } from '@pageloom/print';
import { notoFonts } from '@pageloom/print-fonts-noto';

const printer = createPrinter({
  subsetter: wasmBytes, // harfbuzzjs/dist/harfbuzz-subset.wasm
  fallbacks: notoFonts((file) => fetchFontBytes(file)),
});
const { pdf } = await printer.print({ html });
```

## What it supports

- **Page setup:** `page.size`, `orientation`, `margins`, `mirrorMargins`; `@page` with size, margins,
  `:first`, `:left`/`:right` and margin boxes (`counter(page)`, `counter(pages)`, `element()`,
  `string()` of an h1 to h3 with `string-set`).
- **Generated content:** `::before`/`::after` with text, `attr()`, `leader()` (dotted, dashed, solid),
  `target-counter(attr(href), page)` and `target-text(attr(href))` for contents pages and
  cross-references.
- **Headers and footers:** HTML with its own CSS; `pageNumber`, `totalPages`, `title`, `date`, `url` and
  `{{name}}` fields; variants for the first, even and last pages (`null` removes one).
- **CSS:** cascade and inheritance, flex and tables, borders, rounded corners, opacity, gradients, page
  breaks, orphans and widows, `font-family` over the fonts you give.
- **Images:** PNG and JPEG from `asset:<name>` (`resources.images`), base64 data URLs, and http(s) through
  `resources.fetch` only. `file:` is never read.
- **Output:** tagged PDF, bookmarks from headings, a table of contents, links, metadata and language,
  attachments, a text or picture watermark, and `prepend`/`append`: whole pages of other PDFs copied as they are
  (`--prepend`/`--append` in the CLI). `printer.merge(files)` and the server's `mergePdfs(files)` join
  several PDFs into one the same way.

- **Data templates:** with `data`, `{{path}}`, `{{{html}}}`, `{{#each}}`, `{{#if}}` and helpers
  (`formatCurrency total "EUR"`, `formatNumber`, `formatDate`, `upper`, `lower`, `qr`, `barcode`, your own
  `helpers`) in the body, header and footer. `<pageloom-qr value>` and `<pageloom-barcode value symbology>`
  on their own lines print QR codes and barcodes. Expressions use Pageloom's safe evaluator; no JavaScript runs. CLI: `--data`.

- **Math and chemistry:** MathML Core `<math>` (tokens, fractions, roots, scripts, limits, tables;
  a TeX annotation is used as written), LaTeX in `data-latex` attributes, and (unless `math.latexDelimiters` is false)
  `$…$` and `\(…\)` in text, with `$$…$$` and `\[…\]` on their own line. Chemistry uses `\ce{…}`.
  Prices such as `$5` stay text. Formulas need a math font: Noto Sans Math from `@pageloom/print-fonts-noto`,
  or a font you give with the script `Zmth`. `math.font` picks a family you supplied; formula blocks are
  read aloud in tagged PDFs ("the fraction 1 over n squared, end fraction").

- **Emoji:** colour emoji come from the bundled Twemoji font (art CC BY 4.0: credit "Emoji graphics by
  Twemoji" where you show them). Text with emoji still copies and searches as text.

- **Passwords:** `output.password: { user?, owner, permissions? }` encrypts the file with AES-256 (PDF 2.0
  security, R6). `permissions` takes `print`, `copy`, `modify` and `annotate`; nothing else is allowed
  without the owner password. Keys are random for each file, so two encrypted prints of the same input differ.
  From the command line, put the passwords in `--options print.json` rather than in a flag.

- **Signatures:** `output.signature: { certificate, key, reason? }` signs the file (PAdES, an invisible
  signature field). `certificate` is DER or PEM (a PEM may carry the chain); `key` is a private key (PKCS #8,
  PKCS #1 or SEC 1, DER or PEM) or a function that signs a SHA-256 digest, for an HSM or cloud KMS. RSA and
  ECDSA (P-256, P-384, P-521). For a trusted time, `timestamp: (request) => Promise<response>` sends the
  RFC 3161 request to your timestamp authority. The signing time is `output.createdAt`. Not with a password
  yet. CLI: `--sign-cert cert.pem --sign-key key.pem --sign-reason "Approved"`.

- **Footnotes:** `.fn { float: footnote }` moves an element's text to the foot of the page where its call
  stands, numbered 1, 2, 3 under a short rule. A long note goes on at the next page's foot. Templates set
  numbering (`document`, `section`, `page`) and format (`1`, `a`, `i`, `*`) per section.
- **Bleed and crop marks:** `@page { bleed: 3mm; marks: crop }`, or `page.bleed` and `page.cropMarks`
  (CLI `--bleed 3mm --crop-marks`), print colour that reaches the page edge 3 mm past it and draw cut lines
  at the corners. The PDF's TrimBox is the page; layout does not change.
- **CMYK:** `device-cmyk(0 20% 100% 10%)` in CSS stays CMYK in the PDF. `output.color: 'cmyk'` (CLI
  `--cmyk`) writes every colour and PNG picture as printer inks, converted without colour management;
  CMYK JPEGs are kept as they are. Not with PDF/A.
- **Fast web view:** `output.linearized: true` (CLI `--linearize`) writes a linearized file, so a browser
  shows the first page before the rest arrives. Not with a password or a signature yet.

- **PDF/A:** `output.pdfA: '2b'` or `'3b'` adds an sRGB output intent and the PDF/A identification. It
  can't be combined with a password or with `prepend`/`append`. 2b takes no attachments; 3b takes any.

- **E-invoices (Factur-X, ZUGFeRD 2, XRechnung):** `output.invoice: { xml }` attaches your invoice's
  CII XML as `factur-x.xml` (`xrechnung.xml`) and makes the file PDF/A-3b, with the profile in the
  XMP. The profile is read from the XML's guideline ID; pass `profile` to state it (they must agree).
  The XML is yours: check it with your e-invoice validator.

- **PDF/UA (accessible PDF):** `output.pdfUA: '1'` writes the PDF/UA-1 identification. It needs
  `metadata.title` and `metadata.language` and tagged output (the default). Links are tagged with
  their address, table cells say what they span, and every glyph maps to text. It combines with PDF/A.

- **Other image formats:** WebP, AVIF, GIF, TIFF and BMP with `resources.decoders` from
  `@pageloom/print-images`.

Options not built yet (`images`, the `amountInWords` helper, ...) are left out with a
`print.not_supported` warning. `page.ranges` fails instead, so a file is
never less protected than asked.

## Moving from Puppeteer or wkhtmltopdf

`fromPuppeteerOptions`, `fromWkhtmltopdfArgs`, `--puppeteer-options` and `pageloom-print wkhtmltopdf ...`; see
[MIGRATING.md](MIGRATING.md).

## Errors and warnings

Errors are `PrintError` with a stable `code` (`print.invalid_options`, `html.too_large`,
`resource.image_missing`, `render.page_limit`, ...) and, for options, the `path` at fault. Problems that do not
stop the print come back as `warnings`, including every unsupported CSS feature.

## Licence

Dual licensed: `AGPL-3.0-only OR LicenseRef-Pageloom-Commercial`. Use it under the GNU AGPL v3.0
([LICENSE](LICENSE)), or under a commercial licence if the AGPL's terms do not fit your product
([COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)). Bundled fonts keep their own licences (SIL OFL 1.1 for Noto;
CC BY 4.0 for the Twemoji artwork, which needs attribution), in the `fonts/` folder.
