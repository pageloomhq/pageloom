# @pageloom/print · HTML to PDF (complete product spec)

Live, editable version: https://claude.ai/artifact/KcgHtk8DsJPQoYRVDYPpYW

A standalone product that prints HTML to PDF with no browser: fast, light, deterministic, and identical on
every machine. You pass the body HTML, optional header and footer HTML, page size and margins (plus data,
images, fonts and output options); it returns a PDF. It lives in the Pageloom monorepo as `packages/print`,
reuses `@pageloom/html`, `engine`, `pdf`, `display-list` and `core`, and is published as one self-contained
npm package. Pageloom's `POST /v1/html/render` and studio HTML import call it.

## 1. Complete feature set

| Area | Features | Release |
|---|---|---|
| Pages | Sizes (A3–A5, B5, Letter, Legal, Tabloid, Executive, custom), orientation, margins, mirrored margins, backgrounds, page ranges | 0.1 |
| Header and footer | Full HTML with scoped CSS, auto or fixed height, distance, first/even/last variants, Puppeteer-style and `{{}}` placeholders | 0.1 |
| Pagination | Page breaks, keep together, orphans and widows, repeated table headers, page counters | 0.1 |
| HTML and CSS | Documents: text, lists, tables, images, SVG, links; block, inline, flex, grid, table layout; box model; colours; gradients | 0.1 |
| Images | PNG, JPEG, SVG, data URLs, assets, remote via `fetch`; WebP, GIF, AVIF, TIFF, BMP via add-on; orientation, colour profiles, downsampling | 0.1 core, 0.2 add-on |
| Fonts | `@font-face`, supplied bytes, system fonts (server entry), Google Fonts helper, Noto fallbacks for every script, subsetting, licence checks, emoji | 0.1, emoji 1.0 |
| Math and chemistry | MathML Core, LaTeX (`data-latex`, `$…$`, `\(…\)`, `\[…\]`), `\ce{}` chemistry, math fonts, accessible math | 0.3 |
| Print CSS | Paged.js-compatible `@page`, margin boxes, named pages, running elements (v1); running strings, cross-references, leaders (v2) | 0.1, 1.0 |
| Navigation | Internal and external links, bookmarks (outline) from headings, generated table of contents | 0.2 |
| Data templates | Optional `data` with `{{value}}`, `{{#each}}`, `{{#if}}`, formatting helpers, safe evaluator | 0.2 |
| Output | Compression, metadata (XMP), viewer preferences, tagged PDF (PDF/UA), PDF/A-2b and 3b with attachments | 0.2, PDF/A 1.0 |
| Security | Passwords and permissions (AES-256), digital signatures (PAdES), redaction-safe output | 1.0, signatures 1.x |
| Post-processing | Watermarks and stamps, append or prepend existing PDFs, merge several HTML documents, attachments | 0.2 |
| Scale | Streaming output, batch printing, worker pool, caches | 0.1 streaming, 0.2 batch |
| Developer tools | CLI with watch and live preview, debug overlay, pagination trace, warnings report, browser preview component, online playground | 0.1 CLI, 0.2 rest |
| Compatibility | Puppeteer `page.pdf()` options and templates, wkhtmltopdf flags, Paged.js CSS, migration guides | 0.2 |
| Delivery | npm library, CLI, Docker HTTP server with OpenAPI, Pageloom cloud API | 0.1, Docker 0.2 |

Not supported, by design: JavaScript in documents, animations, 3D transforms, iframes, interactive web forms.
Everything unsupported is reported as a warning, never silently ignored.

## 2. Usage

```ts
import { printHtml } from '@pageloom/print';

const result = await printHtml({
  html: invoiceHtml,
  css: invoiceCss,
  data: { customer: { name: 'Northwind' }, items },          // optional templating
  page: { size: 'A4', margins: { top: '30mm', right: '18mm', bottom: '22mm', left: '18mm' } },
  header: { html: `<img src="asset:logo" height="24"> <span class="title"></span>` },
  footer: { html: `Page <span class="pageNumber"></span> of <span class="totalPages"></span>` },
  firstPage: { header: null },
  resources: { images: { logo: logoBytes }, fonts: [interRegular, interBold] },
  watermark: { text: 'DRAFT', opacity: 0.12 },
  output: { tagged: true, password: { owner: 'secret', permissions: ['print'] } },
  metadata: { title: 'Invoice INV-2041', language: 'en' },
});
```

Other entry points: `printHtmlStream(options)` (flat memory), `printMany(jobs, { concurrency })` (batch,
server entry), `mergePdfs([...])`, `createPrintServer(options)` (HTTP), `<pageloom-preview>` web component.
CLI: `bunx @pageloom/print in.html -o out.pdf --size A4 --margin "30mm 18mm" --header h.html --footer f.html`,
plus `--data data.json`, `--watch`, `--preview`, `--debug`, `--puppeteer-options opts.json`.

## 3. Options (full)

```ts
type Length = number | `${number}${'pt' | 'mm' | 'cm' | 'in' | 'px'}`;   // numbers are points; 1px = 0.75pt

interface PrintOptions {
  html: string;                          // body: full document or fragment
  css?: string | string[];
  baseUrl?: string;
  data?: Record<string, unknown>;        // enables {{}} templating in body, header and footer
  helpers?: Record<string, (...args: unknown[]) => string>;   // pure formatting helpers only

  page?: {
    size?: PageSize | { width: Length; height: Length };
    orientation?: 'portrait' | 'landscape';
    margins?: Margins | Length;          // default 20mm
    mirrorMargins?: boolean;
    background?: string | { image: string; fit?: 'cover' | 'contain' | 'repeat' };
    ranges?: string;                     // e.g. '1-3,5'
  };

  header?: HeaderFooter | null;  footer?: HeaderFooter | null;
  firstPage?: Variant;  evenPages?: Variant;  lastPage?: Variant;
  pageNumbers?: { start?: number; format?: '1' | 'i' | 'I' | 'a' | 'A' };
  variables?: Record<string, string>;

  toc?: { enabled: boolean; levels?: number[]; title?: string; position?: 'start' | 'marker' };
  bookmarks?: boolean | { levels?: number[] };            // default true (h1–h3)
  watermark?: { text?: string; image?: string; opacity?: number; angle?: number; pages?: 'all' | 'first' };
  prepend?: Uint8Array[];  append?: Uint8Array[];          // existing PDFs
  attachments?: { name: string; data: Uint8Array; mime: string; relationship?: 'Data' | 'Source' | 'Alternative' }[];

  resources?: {
    fonts?: FontInput[];
    images?: Record<string, Uint8Array>;                  // src="asset:name"
    fetch?: (url: string) => Promise<Uint8Array>;         // only way remote resources load
    decoders?: ImageDecoder[];                             // from @pageloom/print-images
  };

  images?: { maxDpi?: number; jpegQuality?: number; colorSpace?: 'srgb' };
  math?: { latexDelimiters?: boolean; font?: 'STIX Two Math' | 'Noto Sans Math' | 'Latin Modern Math' | 'Fira Math' };

  metadata?: { title?: string; author?: string; subject?: string; keywords?: string[]; language?: string; creator?: string };
  output?: {
    tagged?: boolean;                    // default true (PDF/UA-ready structure)
    pdfA?: false | '2b' | '3b';
    compress?: boolean;
    linearized?: boolean;                // fast web view (adr/0127); not with password or signature yet
    password?: { user?: string; owner: string; permissions?: ('print' | 'copy' | 'modify' | 'annotate')[] };
    signature?: {                        // PAdES, adr/0126; not with password yet
      certificate: Uint8Array; key: Uint8Array | SignerFn; reason?: string;
      timestamp?: (request: Uint8Array) => Promise<Uint8Array>;  // RFC 3161 exchange done by the caller
      timestampUrl?: string;             // refused until the SSRF-safe fetcher exists
    };
    viewer?: { displayTitle?: boolean; openOutline?: boolean; fitWindow?: boolean };
    createdAt?: string;                  // deterministic date
  };
  limits?: { maxPages?: number; maxHtmlBytes?: number; timeoutMs?: number };
  debug?: { overlay?: boolean; trace?: boolean };
}
interface HeaderFooter { html: string; css?: string; height?: Length | 'auto'; distance?: Length }
interface Variant { header?: HeaderFooter | null; footer?: HeaderFooter | null }
interface PrintResult {
  pdf: Uint8Array; pages: number;
  warnings: { code: string; message: string; selector?: string }[];
  timings: { parse: number; layout: number; paginate: number; write: number };
  hash: string;
  trace?: PaginationTrace[];
}
```

Defaults: A4 (Letter for Letter locales), portrait, 20 mm margins, no header or footer, page numbers from 1,
bookmarks from h1–h3, compression on, tagged on. Precedence: options > `@page` print CSS > defaults.

## 4. Header and footer HTML

| Value | Class style (Puppeteer-compatible) | Placeholder |
|---|---|---|
| Page | `<span class="pageNumber"></span>` | `{{page}}` |
| Total pages | `<span class="totalPages"></span>` | `{{pages}}` |
| Title | `<span class="title"></span>` | `{{title}}` |
| Date | `<span class="date"></span>` | `{{date}}`, `{{date:YYYY-MM-DD}}` |
| URL | `<span class="url"></span>` | `{{url}}` (from `baseUrl`) |
| Section | `<span class="section"></span>` | `{{section}}` |
| Data | — | any `{{path}}` from `data` or `variables` |

Variants first/even/last (`null` removes). Auto height per variant (body shrinks, never overlaps; warning if
taller than its margin); fixed height clips with a warning; `distance` from the edge; full content width.
CSS scoped both ways; default 9 pt in the body font; images via `asset:`, SVG, data URLs or `fetch`; tagged as
pagination artifacts. Values are inserted as text, never HTML.

## 5. Images

| Format | Support |
|---|---|
| JPEG (baseline, progressive, CMYK converted) | Core; embedded without re-encoding when possible |
| PNG (all bit depths, palette, transparency) | Core; transparency kept as soft mask |
| SVG (files and inline) | Core; drawn as vectors; scripts and external references removed |
| WebP, GIF (first frame), AVIF, TIFF, BMP | `@pageloom/print-images` add-on (WebAssembly decoders), converted on load |
| HEIC | Only through a caller-supplied decoder (patent licensing) |

- Sources: `<img>`, `<picture>` (first supported source), CSS `background-image`, `list-style-image`,
  `content: url()`, in body, header and footer; `asset:`, data URLs, or `fetch` for http(s).
- EXIF orientation applied; metadata stripped; ICC profiles converted to sRGB.
- `object-fit`, `object-position`, `border-radius` clipping, `opacity`.
- `images.maxDpi` downsamples oversized images (never upsamples); each image embedded once per PDF.
- `alt` text becomes the figure's alternative text in tagged PDFs; missing images produce a warning and a
  placeholder box, not a failure (unless `limits.strictResources`).

## 6. Math and chemistry

- **MathML Core:** `<math>` with `mi`, `mn`, `mo`, `mtext`, `mspace`, `mrow`, `mfrac`, `msqrt`, `mroot`,
  `msub`, `msup`, `msubsup`, `munder`, `mover`, `munderover`, `mmultiscripts`, `mtable`/`mtr`/`mtd`,
  `mstyle`, `mpadded`, `menclose`; `display="block"` or inline.
- **LaTeX:** elements with `data-latex`; and with `math.latexDelimiters` (default on), `$…$`, `\(…\)`,
  `\[…\]` and `$$…$$` in text, the subset used by KaTeX and MathJax documents (fractions, roots, scripts,
  big operators, matrices, `cases`, `aligned`, accents, Greek, operators, arrows, `\text`).
- **Chemistry:** `\ce{…}` (mhchem subset): formulas, charges, states, arrows with conditions.
- **Layout:** OpenType MATH table rules with STIX Two Math by default; inline formulas sit on the text baseline.
- **Pages:** formulas never split; display formulas keep with the preceding paragraph.
- **Accessibility:** formulas carry MathML and spoken text in tagged PDFs; copied text keeps correct Unicode.
- Unsupported commands or elements produce a warning and render their text content.

## 7. Fonts

- `@font-face` with sources from `resources.fonts`, data URLs or `fetch`; TTF, OTF, WOFF, WOFF2; variable fonts.
- Server entry: `registerSystemFonts()` reads fonts installed on the machine (opt-in, for determinism).
- `googleFonts(['Inter:400,700'])` helper downloads and caches Google Fonts through `fetch`.
- Built-in fallbacks: the Noto family for every script (optional package `@pageloom/print-fonts-noto`, loaded
  only for scripts a document uses); metric-compatible fallbacks for Arial, Times New Roman, Calibri, Cambria.
- Every script shaped by HarfBuzz; mixed right-to-left text; hyphenation by language.
- Fonts subset per document; embedding permissions checked (forbidden fonts refused with a warning and fallback).
- Emoji: monochrome Noto Emoji in 0.x; colour emoji (COLR fonts) in 1.0.

## 8. Print CSS (Paged.js-compatible)

| Print CSS | Release |
|---|---|
| `@page` size, margins, `:first`, `:left`, `:right`, `:blank` | 0.1 |
| Margin boxes (all 16) with `counter(page)`, `counter(pages)` | 0.1 |
| Named pages (`page: x`) | 0.1 |
| `break-before/after/inside`, orphans, widows | 0.1 |
| `thead`/`tfoot` repeated on every page | 0.1 |
| `position: running(x)` + `content: element(x)` | 0.1 |
| `string-set` + `string()`; `target-counter()`, `target-text()`; `leader()` | 1.0 |
| Footnotes (`float: footnote`; `::footnote-call` and `::footnote-marker` are reported) | 1.x (built) |
| `@page { bleed; marks: crop }`, bleed and crop marks | 1.x (built) |
| `device-cmyk()`; `output.color: 'cmyk'` (plain conversion, no ICC or PDF/X) | 1.x (built) |

## 9. Navigation and structure

Links (`<a href>` external, `#id` internal) become clickable; bookmarks from headings (configurable levels);
`toc` option generates a table of contents with page numbers and leaders at the start or at a
`<div data-toc>` marker; headings, lists, tables and figures become a tagged structure tree with reading order
and language (`lang`).

## 10. Data templates

With `data`, body, header and footer support `{{path}}` (escaped), `{{{path}}}` (sanitized HTML),
`{{#each list}}…{{/each}}` with `{{@index}}`, `{{#if cond}}…{{else}}…{{/if}}`, and helpers
(`formatDate`, `formatNumber`, `formatCurrency`, `amountInWords`, `upper`, `lower`, `qr`, `barcode`).
Expressions use Pageloom's safe evaluator; no JavaScript runs. Missing values produce warnings.

## 11. Output, security and post-processing

- **Compression** of streams and fonts; object streams; optional linearized (fast web view) output in 1.x (`output.linearized`, CLI `--linearize`; adr/0127).
- **Metadata:** document info and XMP; viewer preferences.
- **Tagged PDF (PDF/UA-ready)** on by default; **PDF/A-2b and 3b** with output intent, embedded fonts and
  attachments (for example e-invoice XML); validated with veraPDF in CI.
- **Passwords and permissions:** AES-256, owner and user passwords.
- **Digital signatures (1.x):** PAdES baseline with certificate and key or a signer callback (HSM, cloud KMS),
  optional timestamp authority (through the caller's `timestamp` callback; adr/0126).
- **Watermarks and stamps:** text or image, opacity, angle, all pages or first page.
- **Merge:** `prepend` and `append` existing PDFs (their pages copied without re-rendering), `mergePdfs()` for
  several printed documents, attachments of any file.

## 12. Scale and performance

- Streaming output with flat memory; 10,000-page documents supported.
- `printMany(jobs, { concurrency })` uses a worker pool (server entry); shared font and stylesheet caches.
- Targets on a mid-range server core: one-page invoice under 50 ms warm, 100-page report under 2 s, memory
  under 150 MB for 1,000 pages. Benchmarks in CI; regressions block releases.

## 13. Developer experience

- **CLI:** options as flags or `--options print.json`; `--watch` re-prints on change; `--preview` opens a
  local live preview; `--debug` writes an overlay PDF (box outlines, margins, header and footer areas) and a
  pagination trace.
- **Warnings report:** every unsupported CSS property, missing resource or overflow, with selector.
- **`<pageloom-preview>` web component:** renders the same output in the browser (canvas, Web Worker) for
  in-app previews, identical to the PDF.
- **Online playground:** paste HTML, header and footer, see the PDF instantly in the browser (runs locally via
  WebAssembly; marketing and support tool).
- **Typed errors** with stable codes and documented fixes.

## 14. Compatibility and migration

- **Puppeteer/Playwright:** `fromPuppeteerOptions(page.pdf options)` maps `format`, `width`, `height`,
  `margin`, `landscape`, `displayHeaderFooter`, `headerTemplate`, `footerTemplate`, `printBackground`,
  `pageRanges`, `scale`, `preferCSSPageSize`; their header and footer templates work unchanged.
- **wkhtmltopdf:** CLI flag mapping (`--page-size`, `-T/-B/-L/-R`, `--header-html`, `--footer-html`,
  `--orientation`).
- **Paged.js:** print CSS as in section 8.
- **Migration guides** for each, listing what changes (mainly: no JavaScript in documents).

## 15. Errors, limits, security, determinism

Errors: `PrintError { code, message, path? }`: `print.invalid_options`, `html.too_large`, `html.parse_error`,
`resource.font_missing`, `resource.image_missing`, `resource.image_unsupported`, `math.parse_error`,
`template.missing_value`, `render.page_limit`, `render.timeout`, `output.pdfa_violation`, `output.signature_failed`.
Limits (defaults): 10 MB HTML, 1,000 pages, 30 s, nesting 256; configurable.
Security: no JavaScript; scripts, handlers, `javascript:` dropped; no own network or file access; `file:`
refused; data values escaped; SVG sanitized; decoders run in WebAssembly with memory limits.
Determinism: same inputs and version → byte-identical PDF in every runtime; dates from options, never the clock.

## 16. Architecture

1. `@pageloom/html` parses body, header and footer separately (scoped CSS), MathML and LaTeX into math blocks.
2. `@pageloom/print` validates options, applies data templates, assembles the template (page setup, sections,
   variants, placeholders, TOC, watermark), prepares images (decoders) and fonts (ResourceProvider).
3. `@pageloom/engine` lays out and paginates; `@pageloom/pdf` writes, then post-processes (merge, attachments,
   PDF/A, encryption, signatures).
No layout code in `print`. Library portable (no React, DOM, `node:*`, `bun:*`); `server` and `cli` entries
are separate.

```
packages/print/
├── src/index.ts           printHtml, printHtmlStream, mergePdfs, types
├── src/options.ts         validation, defaults, lengths
├── src/templates.ts       {{}} data templates
├── src/assemble.ts        options + parsed HTML → template
├── src/placeholders.ts    header/footer values
├── src/resources.ts       fonts, images, fetch, decoders
├── src/postprocess.ts     watermark, merge, attachments, encryption, signatures
├── src/compat/            puppeteer.ts, wkhtmltopdf.ts
├── src/server/            printMany, worker pool, createPrintServer, system fonts (node/bun only)
├── src/cli.ts             CLI (node/bun only)
├── src/preview/           <pageloom-preview> web component
└── test/                  unit, golden, corpora, conformance
packages/print-images/      WebP, GIF, AVIF, TIFF, BMP decoders (WebAssembly)
packages/print-fonts-noto/  Noto fallback fonts by script
```

## 17. Quality

- Golden PDFs for every feature at page boundaries in three scripts.
- Public **conformance suite**: corpora for Puppeteer templates, Paged.js documents, MathML and LaTeX, images,
  fonts; results published per release.
- Determinism (two runs, two runtimes), veraPDF for PDF/A and PDF/UA, fuzzing of HTML, CSS, SVG and images,
  security inputs, benchmarks. Release tests run against the bundled packages in a clean project.

## 18. Distribution and business

| Channel | What ships |
|---|---|
| npm | `@pageloom/print` (core), `@pageloom/print-images`, `@pageloom/print-fonts-noto` |
| CLI | `bunx` / `npx @pageloom/print` |
| Docker | `pageloom/print-server`: HTTP API with OpenAPI, health checks, metrics; drop-in for browser-based PDF services |
| Cloud | Pageloom API `POST /v1/html/render`, per-page pricing |
| Clients | Thin HTTP clients for Python, Java, .NET, PHP, Go (generated from OpenAPI) |

**Editions (licence and prices are open decisions):**

| Edition | For | Includes |
|---|---|---|
| Community | Individuals, evaluation, open source | Core printing, header/footer, print CSS v1, images core, CLI; watermark "Pageloom" optional removal not included |
| Pro | Companies | Everything in 0.x/1.0: add-ons, math, templates, TOC, merge, passwords, Docker server, priority fixes |
| Enterprise | Regulated and large customers | PDF/A, signatures, long-term support releases, SLA, offline licence keys, source escrow |

- **Website and docs:** landing page with the playground, quick start, cookbook (invoices, reports, books,
  certificates), API reference, print CSS guide, migration guides, conformance results, changelog.
- **Support:** GitHub issues for Community; email with SLA for Pro and Enterprise.
- **No telemetry** by default.
- **Versioning:** semantic; output changes only in majors or behind a compatibility option; changelog records the
  bundled engine version.

## 19. Releases and milestones

| ID | Milestone | Release |
|---|---|---|
| PR.1 | Options, defaults, lengths, validation, errors | 0.1 |
| PR.2 | Body printing: page size, margins, pagination, repeated table headers | 0.1 |
| PR.3 | Header and footer HTML: scoped CSS, heights, distance, placeholders, variables | 0.1 |
| PR.4 | Variants first/even/last | 0.1 |
| PR.5 | Print CSS v1; images core; fonts and Noto fallbacks | 0.1 |
| PR.6 | CLI, streaming, bundling, README → **0.1 beta** | 0.1 |
| PR.7 | Links, bookmarks, TOC; watermark; merge, append, attachments | 0.2 |
| PR.8 | Data templates and helpers | 0.2 |
| PR.9 | `print-images` add-on; image options (maxDpi, colour) | 0.2 |
| PR.10 | Puppeteer and wkhtmltopdf compatibility; migration guides; batch and worker pool; Docker server; playground and preview component → **0.2** (the MCP `print_html` tool, OT.1, ships with 0.2 or right after) | 0.2 |
| PR.11 | MathML and LaTeX, chemistry → **0.3** | 0.3 |
| PR.12 | Print CSS v2; PDF/A-2b/3b; passwords; colour emoji; conformance suite published → **1.0** | 1.0 |
| PR.13 | Digital signatures; linearized output; footnotes | 1.x |
| PR.14 | Bleed and crop marks; CMYK output | 1.x |

## 20. Launch checklist (1.0)

Docs site and playground live · conformance results published · benchmarks published against browser-based tools
(same documents, honest methodology) · licence and pricing final · Docker image signed · npm provenance enabled ·
security review done · support channels ready · launch posts and migration guides · llms.txt and comparison pages (Puppeteer alternative, HTML to PDF without Chrome).
