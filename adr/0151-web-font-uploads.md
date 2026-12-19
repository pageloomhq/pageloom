# 0151. WOFF and WOFF2 font uploads

- Status: accepted
- Date: 2026-12-19

## Context

Font uploads (adr/0144) refused WOFF and WOFF2, the formats most web fonts come in, until a decoder
dependency was approved. The owner approved one on 2026-12-19.

## Decision

- **WOFF2:** `woff2-encoder` 2.0.0 (MIT, no dependencies, Google's woff2 compiled to WebAssembly,
  published 2025-01-29), used only in `apps/api` through its `decompress` entry.
- **WOFF 1.0:** unpacked by our own code (`apps/api/src/common/web-fonts.ts`), each table inflated
  with zlib.
- The size the file declares for the font inside is checked against `MOST_FONT_BYTES` (30 MB)
  before anything is decoded, and the result is checked again. A broken file is
  `FONT_REJECTED` with `font_invalid`; a too-large one with `font_too_large`.
- The unpacked TrueType or OpenType font is what is stored, checked (`fsType`) and embedded;
  `sourceFormat` records `woff` or `woff2`. WOFF2's glyph transform means the unpacked bytes can
  differ from the original TTF, so the same font uploaded as TTF and as WOFF2 may be kept twice.

## Consequences

- Font collections (TTC) are still refused.
- The engine is unchanged: it only ever sees plain fonts.
