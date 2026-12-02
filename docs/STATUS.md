# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.2 Text engine, part C2b (center, right and decimal tab stops, leaders)
- **State:** 1.2 in progress; 1.1 and parts A, B, C1, C2a (PR #32) done. C2b (`e518f42`, `feat/1.2-aligned-tabs`) is
  committed, not pushed, no PR. Golden `tabs-aligned` **not approved** (no snapshot, `bun run golden` fails)
- **Next item:** user checks `out/tabs-aligned.pdf` (Chrome, Acrobat, OS viewer), runs `golden:approve tabs-aligned`;
  commit snapshot, push, PR. Then 1.2 D (hyphenation, vertical align, auto-shrink, shaping cache if benchmarked)
- **Open problems:**
  - Tabs: a right-stop field that does not fit wraps without its tab, so a long contents title leaves its page number
    at the left (ADR 0022 break rule); C2b review fixes not re-reviewed; `tabs` PDF not confirmed in the three viewers
  - Text engine: C1, C2a review fixes not re-reviewed; no justification benchmark (lines are cut twice);
    `text/paragraph.ts` has 958 lines; timing tests in `text/spacing.test.ts` (1.5 s) and `text/tabs.test.ts` may fail
    on slow CI; no CJK justify; spaced and Arabic copy text imperfect
  - A huge RTL line is slow, then crashes (`text/bidi.ts` `visualOrder`: fix or cap it); unseeded property tests can fail
  - Corpus: `Hang`, `Hani`, `Hira`, `Kana`, `Zsye` need CFF or variable fonts (1.8). No italics; no per-plugin goldens
  - Text: links (`text/service.ts:42`), decorations, sub/superscript rejected; RTL cluster split across fonts rejected
    (`text/itemize.ts:100`); RTL above U+FFFF never drawn (no font); no mixed-style benchmark
  - Line breaks: Thai, Lao, Khmer, Myanmar need dictionaries; soft hyphens wait for D; a mark after a space may change
    font; U+2028 resets direction (`text/break.ts:70`)
  - `.claude/settings.json:10` allows `bun run golden:*`, so the agent can run `golden:approve`: user to add a deny
  - Fonts: HarfBuzz objects freed late (memory grows, ADR 0018, 3.3) and every language tag kept (`text/shape.ts:158`);
    a wrong provider hash can give an unreadable PDF
  - Slice (ADR 0013): column `cell` rejected (`engine/src/resolve/runs.ts:50`, 2.4); registry type cast
    (`plugins/src/registry.ts:9`); long tables quadratic, no row limit (`plugins/src/table/data.ts:19`, 2.4/2.7)
  - Rejected until built: RTL tabs, lists, linked or `last` headers, body page numbers, keep-with-next (2.2), orphans,
    widows, inner flow rules, images, gradients, transparency. Taffy unused until 1.5. Render report (1.13): font warnings only, which `generatePdf` drops (`render/document.ts:397`, ADR 0015)
  - Canvas check misses sub-point shifts (`scripts/canvas-check.ts:31`). Display list lacks balance checks and a size
    limit (`display-list/src/binary.ts:259`). `TextError`, `LayoutError`, `PdfError` lack codes. TrueType only (ADR 0009)
  - pdfme: no real export tried; no vertical alignment, auto size, corner radius (ADR 0008); 6 s test limit; import
    (3.10) needs a size limit. Commands check only added values, no delete; linter misses pattern-fill cycles; engine
    must skip cyclic and `expanded_*` components; PDF and HTML must enforce the link list; design doc needs model v2
    changes; Compose never run; pageloom-dev MCP fails to start, `bun` not on its `PATH`
- **Decisions made this session:** ADR 0023 (leaders are strokes on the line box, not text; aligned text stays in the
  line; no justification after a non-left stop; dots and dashes align from the box edge)
- **Notes for next session:** fonts in `assets/fonts/manifest.json`; corpus in `tests/corpus`; ask before downloading;
  the user approves goldens and pushes; make branches with `--no-track`; agent cannot read `out/`, snapshots,
  `bidi-js` sources or `harfbuzzjs/dist`; prefix `PATH="$HOME/.bun/bin:$PATH"`; Bun 1.4.5, 1.4.4 pinned
