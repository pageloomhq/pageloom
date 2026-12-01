# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.2 Text engine, part B (mixed styles in one paragraph, right-to-left above U+FFFF)
- **State:** 1.2 in progress; 1.1 and part A done. B is committed (`5303b3a`) on `feat/1.2-mixed-styles`, not pushed,
  no PR. `mixed-styles` golden approved, golden check not re-run since. Review fixes were not reviewed again
- **Next item:** merge B; fix PR for rule L1; then 1.2 C (justify, letter spacing, indents, paragraph spacing, tab
  leaders), D (hyphenation, vertical align, auto-shrink, shaping cache if benchmarked). Per part: plan, PR, goldens
- **Open problems:**
  - Rule L1: a trailing space can be drawn twice (`text/paragraph.ts:364`, `text/bidi.ts:51`); line width differs
    from placed glyphs with isolates and invisibles (`text/paragraph.ts:315`); property test catches neither
  - A huge RTL line is slow, then crashes (`text/bidi.ts:85`: fix or cap text length before outside input)
  - Text: links (`text/service.ts:26`), decorations, sub/superscript rejected; RTL cluster split across fonts rejected
    (`text/itemize.ts:100`); RTL above U+FFFF never drawn (no font); no mixed-style benchmark
  - Line breaks: Thai, Lao, Khmer, Myanmar need dictionaries (own decision); tabs rejected (`text/itemize.ts:77`, C);
    soft hyphens wait for D; a mark after a space may change font; U+2028 resets direction (`text/break.ts:70`)
  - Corpus: `Hang`, `Hani`, `Hira`, `Kana`, `Zsye` need CFF or variable fonts (1.8). No italics. User to check that
    `.claude/settings.json` denies `golden:approve` and its script (line 10 allowed it)
  - Fonts: HarfBuzz objects freed late, so memory grows with many fonts (ADR 0018, 3.3); HarfBuzz keeps every language
    tag (`text/shape.ts:141`); a wrong provider hash can give an unreadable PDF
  - Slice (ADR 0013): column `cell` rejected (`engine/src/resolve/runs.ts:50`, 2.4); registry type cast
    (`plugins/src/registry.ts:9`); long tables quadratic, no row limit (`plugins/src/table/data.ts:19`, 2.4/2.7)
  - Rejected until built: linked or `last` headers, body page numbers, keep-with-next (2.2), orphans, widows, inner
    flow rules, images, gradients, transparency. Taffy unused until 1.5. Render report (1.13): font warnings only,
    which `generatePdf` drops (`render/document.ts:397`, ADR 0015)
  - Canvas check misses sub-point shifts (`scripts/canvas-check.ts:31`); no per-plugin goldens. Display list lacks
    balance checks and an input size limit (`display-list/src/binary.ts:259`). `TextError`, `LayoutError`, `PdfError`
    lack codes. Poppler copies some Arabic and Hindi badly; TrueType only (ADR 0009, 1.8)
  - pdfme: no real export tried; no vertical alignment, auto size, corner radius (ADR 0008); 6 s test limit; import
    (3.10) needs a size limit. Commands check only added values, no delete; linter misses pattern-fill cycles; engine
    must skip cyclic and `expanded_*` components; PDF and HTML must enforce the link list; design doc needs model v2
    changes; Compose never run; pageloom-dev MCP fails to start, `bun` not on its `PATH`
- **Decisions made this session:** ADR 0020 (line height per line by largest size; a cluster takes its first visible
  character's style; the paragraph style's font counts on every line, so plugins must request that style)
- **Notes for next session:** fonts in `assets/fonts/manifest.json`; corpus in `tests/corpus`; ask before downloading;
  the user approves goldens and pushes (use `push -u`: branch tracks `origin/main`); agent cannot read `out/`,
  snapshots or `bidi-js` sources; prefix `PATH="$HOME/.bun/bin:$PATH"`; Bun 1.4.5, 1.4.4 pinned
