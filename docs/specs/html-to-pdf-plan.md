# Pageloom — HTML to PDF plan

> **Note:** written before template model v2. Where this spec mentions elements, frames or `pages[].elements`, read them as v2 blocks and sections (`docs/design/model.md`). Files in `docs/design/` win on any conflict.

Live, editable version with the pipeline diagram: https://claude.ai/artifact/G1D3mF31UfkFWSyGhLUt4g

A detailed plan for HTML to PDF in Pageloom. **Decision:** we build our own **native HTML renderer** first: a lightweight, browser-free renderer compiled for WebAssembly and JavaScript, using our own text engine, tables, pagination and PDF writer. A headless browser (Chromium) is moved to later, as an optional compatibility engine for customers whose HTML needs JavaScript.

Total estimate: about 14 to 18 weeks for one developer, running alongside the backend work (roadmap items 3.9 to 3.12), with the first paid release after milestone N5.

## Why native first

- **Light:** a few MB of memory and tens of milliseconds per page, against hundreds of MB and seconds for a browser, so HTML pages cost about the same to serve as designed templates.
- **Runs everywhere:** in workers, inside the engine package for partners, in the browser for live previews, and on offline self-hosted installs with no browser to install.
- **Safer:** no JavaScript runs and the renderer can only see the HTML, fonts and images we hand it.
- **Identical to the editor:** the same text engine, layout and display list draw the preview and the PDF.
- **Trade-off:** it supports a documented set of HTML and CSS for documents, not everything a browser does, and no JavaScript. Unsupported features are skipped and listed in the response, never silently ignored.

## How it works

Customer app → API (checks + credits) → template worker running the native HTML renderer → storage → PDF or signed link back to the customer. Inside the worker:

1. **Parse:** HTML into a document tree (parse5), CSS into rules (css-tree), including a built-in default stylesheet like a browser's.
2. **Cascade:** match selectors, apply specificity and inheritance, and compute final values for every supported property.
3. **Layout:** block, flexbox and grid boxes are laid out by **Taffy** (a layout library compiled to WebAssembly); every piece of text is measured and shaped by **our text engine**, so every script works; tables use our Phase 2 table layout.
4. **Paginate:** split the laid-out content across pages using print CSS (`@page`, page breaks, keep-together, widows and orphans), with repeating headers and footers and page counters.
5. **Draw:** backgrounds, borders, images, text and links go into our display list, which becomes the PDF (or the canvas preview).

## What HTML and CSS version 1 supports

| Area | Version 1 | Later |
| --- | --- | --- |
| Elements | Headings, paragraphs, spans, links, lists, tables, images, line breaks, `div`, `section`, `header`, `footer`, `figure`, inline SVG | Forms as fillable fields, `details`, `video` (never) |
| Display | block, inline, inline-block, flex, grid, table and its parts, list-item, none | Multi-column layout |
| Box model | width, height, min and max sizes, margin, padding, border, border-radius, box-sizing, gap | Outlines, shadows |
| Positioning | static, relative, absolute (within the page) | Floats with text wrapping, fixed |
| Text | font-family, size, weight, style, line-height, letter-spacing, text-align (including justify), text-decoration, text-transform, white-space, direction, unicode-bidi, word-break, hyphens | Text shadows, vertical writing modes |
| Colour and backgrounds | color, background-color, background-image (assets), linear gradients, opacity | Radial gradients, blend modes |
| Fonts | @font-face with workspace fonts, fallback to the built-in Noto family for every script | Variable font axes |
| Print | @page size and margins, page-break and break-before/after/inside, orphans, widows, page counters, running headers and footers | Footnotes, margin boxes beyond header and footer |
| Not supported | JavaScript, CSS animations, 3D transforms, iframes, external resources other than images and fonts | Chromium engine for these, later |

## Milestones

| ID | Milestone | Weeks | Delivers | Check |
| --- | --- | --- | --- | --- |
| N0 | Spike and decision | 2 | Taffy in WebAssembly with our text engine measuring text; compare litehtml and Blitz on the HTML corpus; decide on an interim engine if needed; ADR | ADR accepted, with a corpus page rendered end to end |
| N1 | Parse and cascade | 2 | HTML and CSS parsing, default stylesheet, selector matching, specificity, inheritance, computed values | Computed styles match a reference browser on the corpus |
| N2 | Layout | 3 | Block, inline, flex and grid via Taffy; text through our engine; tables; images | Single-page corpus layouts match within tolerance |
| N3 | Pagination and print CSS | 3 | Fragmenting across pages, break rules, running headers and footers, page counters | Long invoices and reports paginate correctly |
| N4 | Drawing and output | 2 | Backgrounds, borders and radius, gradients, opacity, links, tagged structure from semantic HTML | Golden PDFs and canvas match |
| N5 | HTML templates and API | 2 | `kind: html` templates, safe placeholders and helpers, endpoints, unsupported-feature report | A developer converts HTML from the docs alone |
| — | **Release: HTML to PDF beta** | — | Paid API for HTML documents and HTML templates | First paying customers |
| N6 | Quality and docs | 1 + ongoing | Full corpus, benchmarks, supported CSS reference, print CSS guide | Corpus and benchmarks in CI |
| N7 | HTML import to template JSON | 2 to 3 | Converter from the renderer's own layout boxes to our template format, with a fidelity report | Imported invoice matches its HTML render |
| N8 | Browser preview and packages | 1 | The renderer running in the editor for live HTML previews and inside the partner engine package | Same output in browser and server |

## Milestone details

**N0 · Spike.** Build Taffy for WebAssembly (or use existing JavaScript bindings if they are mature), wire its measure callback to our text engine, and render one corpus invoice end to end. Compare against litehtml and Blitz for coverage and effort. If customers need HTML to PDF before N5, decide here whether to run WeasyPrint as a temporary engine behind the same API.

**N1 · Parse and cascade.** parse5 for HTML (the same parsing rules browsers use), css-tree for CSS, our own selector matcher and cascade for the supported properties only. Unknown properties are collected for the unsupported-feature report.

**N2 · Layout.** Taffy computes block, flex and grid boxes; inline content (text, inline images, inline-block) becomes rich-text runs laid out by our text engine, which reports sizes back to Taffy. Tables reuse the Phase 2 table layout. Images go through the images and assets pipeline.

**N3 · Pagination.** Lay content out at page width, then fragment it at page boundaries following break rules, splitting text between lines and tables between rows with repeated headers. Running headers and footers come from elements marked for them (for example `position: running(header)` or a `data-pdf-header` attribute) and support page counters.

**N4 · Drawing.** Every box draws its background, borders and content into the display list; links become clickable; semantic HTML (headings, lists, tables, `alt` text) becomes tagged PDF structure for accessibility.

**N5 · Templates and API.** HTML templates with Handlebars-style placeholders evaluated by our safe evaluator, escaping by default, and helpers shared with the engine: `formatDate`, `formatCurrency`, `amountInWords`, `qr`, `barcode`, `formula` (LaTeX through the math engine) and `image`. Endpoints: `POST /v1/html/render`, `POST /v1/html/jobs`, `POST /v1/html/validate`, and the normal template generate endpoint for `kind: html`. Every response lists unsupported features that were skipped.

**N7 · HTML import.** Because our renderer computes every box itself, import needs no browser snapshot: the converter turns the renderer's box tree into template elements (text, tables, images, shapes, flow stacks and fixed frames) and placeholders into bindings.

## Testing

- **HTML corpus:** invoices with long tables, reports with flexbox and grid, print CSS pages, right-to-left Arabic and Hebrew, Chinese, Japanese and Korean, emoji, web fonts, images in every format.
- **Reference comparison during development only:** Chromium is used in CI as a reference to compare our output against; it never runs in production for this engine.
- **Golden PDFs, canvas equals PDF,** and benchmarks per page in CI.
- **Hostile input:** huge documents, deep nesting, enormous CSS, broken markup; all fail fast with clear errors.

## Later · Chromium compatibility engine

For customers who need JavaScript or full browser CSS, a headless Chromium engine can be added behind the same API as `engine: "chromium"`, with everything planned earlier: an isolated browser pool in its own service, a fresh context per job, JavaScript off by default, all requests through the SSRF-safe proxy, strict limits, a hardened container, a separate queue, higher per-page pricing, and autoscaling. It is built only when customers ask for it.

## Claude Code prompts

Start each session with the build-step, pdf-engine and html-renderer skills and "Plan first".

- **N0:** "Spike the native HTML renderer: get Taffy running as WebAssembly in Bun and the browser, connect its measure callback to our text engine, and render one corpus invoice to PDF. Compare litehtml and Blitz. Write an ADR."
- **N1:** "Create packages/html with parse5 and css-tree, a default stylesheet, selector matching, cascade and computed values for the supported properties in docs/html-to-pdf-plan.md. Collect unsupported properties for the report."
- **N2 to N4:** "Implement layout, pagination and drawing for the native renderer as described, reusing our text engine, tables and display list. Add golden tests from the HTML corpus."

## Risks

| Risk | Mitigation |
| --- | --- |
| Customers' existing HTML uses unsupported CSS or JavaScript | Clear supported-CSS reference, per-request report of skipped features, Chromium engine later on demand |
| Pagination of complex layouts is hard | Start with block flow and tables, then flex and grid fragments; golden tests for each pattern |
| Taffy bindings for WebAssembly are immature | N0 spike decides; Yoga (flexbox only) or our own block layout as fallbacks |
| HTML to PDF is needed before N5 | Optional interim WeasyPrint service behind the same API, decided in N0 |
