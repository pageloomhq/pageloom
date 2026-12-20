# Rendering engine

Contracts (layout tree, fragments, display list, plugin lifecycle, resource provider): `contracts.md`.

One engine renders designed templates, HTML and imports. TypeScript plus two WebAssembly cores; identical in a browser Web Worker and in Bun workers. Pure: it receives template, data, font and image bytes and returns pages. It knows nothing about users, keys, billing, storage, queues or the network.

## Pipeline

```
Template (v2 blocks) ┐
HTML (to blocks)     ├→ Resolve → Layout → Paginate → Display list → PDF writer | Canvas preview
Data (JSON)          ┘
```

1. **Resolve:** bind data, evaluate expressions and calculations, expand `repeat`/`if`, apply styles, components and conditional formatting.
2. **Layout:** stacks, rows and grids are our own (adr/0040, 0041); Taffy is for CSS layout and flowing columns; text shaped and measured by our text engine (HarfBuzz); tables, formulas and images report sizes.
3. **Paginate:** fragment across pages (see `pagination.md`); second pass fills page numbers, counts and references.
4. **Display list:** per-page draw commands: glyph runs, paths, images, links, structure tags.
5. **Output:** PDF writer or canvas backend.

## WebAssembly

| Work | Runs as |
|---|---|
| Shaping and font subsetting | HarfBuzz WebAssembly |
| Box layout | Taffy WebAssembly |
| Patterns | re2js (JavaScript) |
| Resolve, pagination, styles, PDF writing | TypeScript |
| Image decoding fallback | WebAssembly codecs; native library on the server |
| PDF rasterizing for tests | mupdf WebAssembly (tests only) |

Taffy's text measurements are batched and cached (crossing into WebAssembly has a cost). Slow TypeScript modules may later move to Rust/WebAssembly behind the same interface, only when benchmarks prove it.

## Text

Itemize by script, direction and font with a fallback chain (never empty boxes); order with the Unicode bidi algorithm; shape every run with HarfBuzz; break lines by Unicode rules with optional hyphenation; align, justify, tab stops with leaders, line height, letter spacing, vertical alignment, auto-shrink.

## PDF output

Subset CID fonts with ToUnicode maps; JPEG as-is, PNG with soft-mask transparency, SVG as vector paths, each image once per document; links, metadata, structure tags; uploaded PDFs as page backgrounds.

## Components

| # | Component | Package | Runs as |
|---|---|---|---|
| 1 | Template model and migrations | core | TS |
| 2 | Template builder and commands | core | TS |
| 3 | Expression evaluator | core | TS |
| 4 | Validator | core | TS, re2js |
| 5 | Math and LaTeX model | core | TS |
| 6 | Data resolver | engine | TS |
| 7 | Font manager (fallback, metrics, licence checks) | engine | TS |
| 8 | Text engine | engine | HarfBuzz |
| 9 | Layout core | engine | Taffy |
| 10 | Math and chemistry layout | engine | TS |
| 11 | Paginator | engine | TS |
| 12 | Display list | display-list | TS |
| 13 | Canvas backend | engine | TS |
| 14 | PDF writer (streaming) | pdf | TS, HarfBuzz subsetter |
| 15 | PDF parser | pdf | TS |
| 16 | Image decoding | pdf | TS, fflate |
| 17 | Block types | plugins | TS |
| 18 | HTML front end | html | TS |
| 19 | Render report | engine | TS |

Not the engine: URL fetching, image conversion, storage, queues, keys, billing, audit.

## Public API (versioned, the only entry points)

```ts
generatePdf(template, data, resources, options): Promise<Uint8Array | AsyncIterable<Uint8Array>>
renderPreview(template, data, resources, { pages, canvas }): Promise<PreviewResult>
layoutDocument(template, data, resources): Promise<LaidOutDocument>
validateData(schema, data): DataValidation   // @pageloom/core (adr/0137)
htmlToTemplate(html, css, options): TemplateDocument
engineVersion: string
```

A laid-out document carries a `report` (counts, fonts, warnings, adjustments, and timings if the host gives a `clock`; adr/0059). Options also take `layoutCache` (from `createLayoutCache`), which keeps laid-out text between documents so that an edit sets only the text it changed (adr/0058). Options take `profile` (a compatibility profile name; the latest if none) and the laid-out document records `engine: { version, profile }` (adr/0056). `validateData` (in `@pageloom/core`, adr/0137) runs before layout, so a render refuses bad data with every problem at once. `renderPreview` and `htmlToTemplate` arrive with 1.12 and 3.9.

## The five guarantees (built from the start)

1. **Versioning and layout stability (Phase 1):** semantic versions; each published template version records `engineVersion`; layout-changing fixes ship behind compatibility profiles; workers can load several engine builds; every release is diffed against a template corpus.
2. **Deterministic output (Phase 0):** same template, data, resources and engine version give byte-identical PDFs in Bun and the browser; no clock or randomness (IDs and subset tags from hashes, dates passed in); stable ordering; fixed number precision; tested by rendering twice on two runtimes.
3. **Regression checks before publishing (engine Phase 2, screen Phase 4):** named sample data sets are test cases; Publish shows visual diffs, page-count changes and new warnings; also via API and on engine upgrades (`POST .../regression`, adr/0162).
4. **Streaming large documents (Phase 2):** pages produced and written one at a time with flat memory; shared objects (fonts, xref) at the end; two passes for page counts; bulk output merged, zipped or per row with naming patterns.
5. **Standards-ready writer (Phase 1):** structure tree always built (PDF/UA becomes a setting); XMP metadata, output intents, embedded files (PDF/A-3, Factur-X, ZUGFeRD); room for PAdES signatures; correct page boxes and no print scaling; font embedding permissions checked; veraPDF validation in CI.

## Performance

A typical one-page invoice well under 100 ms in a warm worker; only changed blocks re-laid out while editing; only visible pages drawn. Browser budgets: `editor.md`.

## Speed risks and fixes

1. **TypeScript ↔ WebAssembly calls:** measure each paragraph's min/max widths before layout and give Taffy known sizes (re-measure only when available width changes, memoized by width); shape whole paragraphs in one call; pass text by offset in a shared buffer and read glyphs as typed arrays from WebAssembly memory; lay out normal flow in our code and use Taffy only for flex and grid; if boundary cost still dominates, merge text measurement and Taffy into one Rust WebAssembly module.
2. **Complex scripts and large tables:** shaping cache (font, size, text, language, features); row cache by content and column widths; **template compilation** (static parts pre-laid out per template version and engine version at publish); parallel per-record and section rendering, merged in order.
3. **Fonts:** parse once per worker; share parsed data between browser threads where allowed; CJK by character range; warm workers (fonts preloaded, WebAssembly compiled at start-up).
4. **Memory pauses:** struct-of-arrays typed arrays for glyph runs; binary display list; stream and release pages; reuse buffers.
5. **Slow module:** measure → fix algorithm → optimize code → only then port that one module to Rust/WebAssembly behind the same interface, if a benchmark proves it.
6. **Editor:** command patches in, transferable bitmaps out; OffscreenCanvas in the worker; scaled bitmaps first, vectors after.
7. **Keeping it fast:** worst-case corpus (500-row invoice, 60-column table, mixed Arabic and Hindi, formula paper, 10,000-record merge, CJK report, effects-heavy certificate, vector-heavy design); per-stage timings in benchmarks and traces; CI budgets; profiling guide (performance skill, `/bench`). Built so far: `bun run bench:corpus` and `check:bench` over four documents, with `bench/budgets.json` and `bench/baseline.json` (adr/0060).

| Fix | Built in |
|---|---|
| Pre-measurement, paragraph shaping, typed arrays, flow without Taffy | 0.8, then 1.2 and 1.5 |
| Compact glyph runs, binary display list | Phase 1 |
| Shaping, row and font caches; warm workers | Phases 1 and 3 |
| Template compilation | Phase 2 (engine), Phase 3 (publish) |
| Parallel per-record and section rendering | Phase 3 |
| Worst-case corpus, stage timings, CI budgets | 1.13 and every phase after |

8. **Visual extensions:** unused fields and tools cost nothing; raster effects cached per block and moved as bitmaps while dragging; paths simplified on screen; pattern tiles reused; image adjustments applied once and cached; thumbnails in idle time; bounded clipboard history. Measured by the effects-heavy and vector-heavy benchmark cases.
