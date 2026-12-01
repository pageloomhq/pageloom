# 0009. PDF writer: streaming, subset fonts and text extraction

- Status: accepted
- Date: 2026-12-01

## Context

Item 0.6 had to show that our own writer can stream deterministic PDF files with embedded, searchable text
(`docs/design/engine.md`, "PDF output"; ADR 0005).

## Decision

- Each page is written as it is added. Fonts, resources, the page tree, the catalog, the xref table and the
  trailer come last. The caller awaits each page; the sink may be asynchronous.
- Streams are compressed with fflate. The file ID is the SHA-256 of the SHA-256 of every chunk (WebCrypto has
  no incremental hash). The subset tag comes from the hash of the subset.
- Fonts are subset with `harfbuzz-subset.wasm` from harfbuzzjs through a small wrapper over its C API. The
  caller passes the WebAssembly bytes. Glyph IDs are retained, so the CID is the glyph ID.
- ToUnicode holds one string per glyph, preferring text the glyph stands for alone. A cluster of several
  glyphs, or a glyph standing for other text than before, is wrapped in a `/Span` with `/ActualText`.
  Text with invisible characters (soft hyphens, joiners, direction controls) is treated like a cluster, so it
  never becomes what the glyph usually stands for (added in 0.7).
- Only static TrueType-outline fonts are accepted.

## Consequences

- The writer's input types are local to `pdf`. 0.10 defines the display list, and 0.11 moves the writer to it
  (ADR 0012).
- `/ActualText` depends on the viewer. Poppler reads it, but adds a space after a combining mark placed by
  offset (`q̂ )`). Viewers that ignore it fall back to ToUnicode. 0.7 must check Hindi and Arabic extraction
  in real readers.
- A caller must put a cluster's text on the first glyph drawn, also for right-to-left runs.
- Memory still grows slightly with page count (page references, offsets and chunk hashes).
- A new fflate or harfbuzzjs version can change output bytes, so upgrades are engine changes.
- Not covered: browser byte identity in CI (0.11), CFF and variable fonts, font embedding permissions, images,
  links, metadata and structure tags. No independent parser checks output in CI until mupdf (0.9).

## Checks in 0.7 (shaping spike)

- Bun 1.4.5 and headless Chromium 157 wrote identical bytes for a page with English, Hindi and Arabic.
  `scripts/serve-spike.ts` repeats the check in any browser. It is not part of CI.
- A browser bundle of harfbuzzjs 1.6.4 needs the `module` import marked external (it runs only on Node), and
  `harfbuzz.wasm` served next to the bundle.
- Poppler's text extraction is exact for the Latin line and one Hindi line. It adds a space in `कुल`, and adds
  spaces inside Arabic words and misorders some Arabic and mixed-direction lines. Chrome, Acrobat and other
  viewers are not checked yet.

## Alternatives considered

- **Renumbering glyphs in the subset:** smaller width and outline tables, but needs a glyph map. Revisit if
  size matters.
- **A PDF library:** the design requires our own writer for streaming and control of the bytes.
- **Hashing the whole file for the ID:** needs the file in memory or our own SHA-256.
