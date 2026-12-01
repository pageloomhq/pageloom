---
name: pdf-engine
description: Engine work: text, layout, pagination, display list, PDF writer, fonts, golden tests, determinism, engine contracts.
---

# PDF engine

Contracts first: `docs/design/contracts.md` (layout tree, fragments, display list, resource provider). Source of truth: `docs/design/engine.md`, `docs/design/pagination.md` and `docs/design/testing.md`.

## Architecture you must keep

```
generatePdf(template, data, { fonts, assets }) → Promise<Uint8Array>

resolve → measure → layout + paginate → display list → backend (pdf | canvas)
```

- **Pure and portable:** `packages/core`, `packages/pdf`, `packages/engine` and plugin render code
  must not import React, `node:*`, `bun:*`, `fs` or globals that don't exist in browsers. File
  access happens only in `scripts/` and `apps/`. Fonts and assets arrive as bytes.
- **Display list is the contract:** layout never writes PDF operators directly. Draw commands
  (glyph runs with positions, paths, images, links, tags) go into a per-page display list; the PDF
  and canvas backends both consume it. Never add a separate preview path.
- **No auth, keys, credits or storage** inside the engine. Ever.
- **Units are points** throughout. PDF's origin is bottom-left; convert y once, in the PDF backend.

## Text

1. Itemise into runs by script, direction and font (fallback chain per run; never draw .notdef boxes).
2. Order with bidi-js (UAX #9).
3. Shape each run with harfbuzzjs → glyph IDs + advances + offsets. Never place characters
   by Unicode code point; always use shaped glyphs.
4. Break lines with `text/break.ts` (our UAX #14, adr/0019); optional hyphenation with `hyphen`.
5. Fit: alignment, justify, line height, letter spacing, vertical align; auto-shrink by binary
   search on font size between template min and max.

Cache parsed fonts per process; shaping results may be cached by (font, size, text, features).

## PDF writer

- Objects, Flate streams (fflate), xref table, trailer; write valid PDF 1.7.
- Fonts: Type0 + CIDFontType2, Identity-H, subset with HarfBuzz's subsetter, `/W` widths array,
  **ToUnicode CMap** so text is searchable and copyable.
- Images: JPEG passthrough (DCTDecode); PNG decoded, alpha as `/SMask`; SVG as paths; one XObject per
  image per document. Full rules in the images-assets skill.
- Links as `/Annots` link annotations; document `/Info` metadata; tagged structure (`/StructTreeRoot`,
  marked content) for reading order from Phase 2.
- Background pages from uploaded PDFs as Form XObjects (needs our parser; treat input as hostile:
  size limits, timeouts, no infinite loops on circular references).

## Layout and pagination (Phase 2)

- Fixed elements stay put; flow elements push following elements down.
- Tables: measure every cell, compute row heights, break rows across pages, repeat header row,
  split rows taller than a page between lines.
- Master header/footer on every page; "Page X of Y" filled in a second pass.
- Keep-together, keep-with-next, widows and orphans; repeating sections; flowing columns;
  fit-to-page shrinks spacing then font size down to template minimums.

## Testing

- Unit tests per stage; property tests with fast-check (fitted text never overflows; pagination
  never loses or duplicates a row; every written PDF re-parses).
- **Golden tests:** each `tests/golden/<name>/` has `template.json`, `data.json` and approved PNG
  snapshots. Render → rasterise with mupdf → compare with pixelmatch → fail on difference and write
  a diff image. Never approve snapshots yourself; give the user the approve command.
- Canvas backend output must match the PDF raster within a small anti-aliasing tolerance.
- Manual check for new PDF features: open in Chrome, Acrobat Reader and the OS viewer.

## Performance targets

Typical one-page invoice: well under 100 ms in a warm worker. Measure before optimising; never
trade correctness of shaping or layout for speed.

## Contract rules

- The PDF writer (`@pageloom/pdf`) and the canvas backend only serialize `@pageloom/display-list`; they never measure or lay out.
- Only the paginator decides page breaks, using break opportunities and keep rules reported by boxes.
- Fonts, images and PDF pages come only through the `ResourceProvider`; the engine never fetches.
- Contract changes need an ADR and updates to `contracts.md`.
