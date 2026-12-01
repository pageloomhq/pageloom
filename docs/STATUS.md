# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.2 Text engine, part A (line breaking, shaping once)
- **State:** 1.2 in progress; 1.1 done. A1 merged (PR #28, ADR 0019). A2 is PR #29 on `feat/1.2-shape-once` (CI was
  running; merge it with this file). Review fixes were not reviewed again. Paginator flake fixed (PR #27)
- **Next item:** 1.2 part B (several styles in one paragraph, right-to-left above U+FFFF), then C (justify, letter
  spacing, indents, paragraph spacing, tab stops with leaders), D (hyphenation, vertical alignment, auto-shrink,
  shaping cache if a benchmark justifies it). One PR and a plan approval per part; golden per option
- **Open problems:**
  - Text: justify and letter spacing (C); links rejected (`engine/src/text/service.ts`); RTL cluster split across
    fonts rejected (`text/itemize.ts`). Review of B: trailing space drawn twice, and width differs from glyphs with
    isolates and invisibles (rule L1 in `text/paragraph.ts`, `trailingStart`; next fix PR); a huge RTL line is
    slow, then crashes (`visualOrder`: fix or cap text before outside input). No font for RTL above U+FFFF
  - Thai, Lao, Khmer, Myanmar need dictionaries for line breaks (own decision, `text/break.ts`); tabs rejected
    (`text/itemize.ts`, C); soft hyphens never break until D (`text/paragraph.ts`); wide word is an error
  - Lines: a mark right after a space may take another font than the next letter; U+2028 resets text direction;
    line breaker memory not measured (`text/break.ts:70`)
  - Corpus: `Hang`, `Hani`, `Hira`, `Kana`, `Zsye` need CFF or variable fonts (1.8). No italics. `golden:approve` is
    allowed by `.claude/settings.json:10`: user to deny it and its script
  - Fonts: dropped HarfBuzz objects are collected late, so memory grows with many distinct fonts (ADR 0018, 3.3);
    HarfBuzz keeps every language tag (`text/shape.ts:141`); a wrong provider hash can give an unreadable PDF
  - Slice (ADR 0013): column `cell` rejected (`engine/src/resolve/runs.ts:50`, 2.4); registry type cast
    (`plugins/src/registry.ts:9`); long tables quadratic, no row limit (`plugins/src/table/data.ts:19`, 2.4/2.7);
    headings not kept with next (2.2)
  - Rejected until built: linked or `last` headers, body page numbers, keep-with-next, orphans, widows, flow rules
    on inner blocks, images, links, gradients, transparency. Taffy unused until 1.5. Render report (1.13): font
    warnings only, which `generatePdf` drops (`render/document.ts:397`, ADR 0015)
  - Canvas check misses sub-point shifts (`scripts/canvas-check.ts:31`); no per-plugin goldens. Display list lacks
    balance checks, and outside input needs a size limit (`display-list/src/binary.ts:259`). `TextError`,
    `LayoutError`, `PdfError` lack codes. Poppler copies some Arabic and Hindi badly; TrueType only (ADR 0009, 1.8)
  - pdfme: no real export tried; v2 lacks vertical alignment, auto font size, corner radius (ADR 0008); timing
    limit 6 s (`core/src/convert/pdfme/convert.test.ts:45`); import (3.10) needs a size limit
  - Commands check only added values, no delete; linter misses pattern-fill cycles; engine must skip cyclic and
    `expanded_*` components; PDF and HTML must enforce the link list; design doc needs model v2 changes; Compose never
    run; pageloom-dev MCP fails to start, `bun` not on its `PATH`
- **Decisions made this session:** ADR 0019 accepted (own UAX #14 line breaking, Unicode 17.0, no dependency)
- **Notes for next session:** fonts in `assets/fonts/manifest.json`; corpus in `tests/corpus`; Unicode files and
  generator in `assets/unicode`, `scripts/generate-unicode.ts`; ask before downloading; the user approves goldens
  and pushes; agent cannot read `out/` or snapshots; prefix `PATH="$HOME/.bun/bin:$PATH"`; Bun 1.4.5, 1.4.4 pinned
