# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.2 Text engine, part D2 (vertical alignment and auto-shrink)
- **State:** 1.2 in progress, only D3 left; 1.1 and A to D1 (PR #34) done. D2 done on `feat/1.2-fit` (`fe1d59e` to
  `ee76267`, goldens `text-box`, `text-shrink` approved, 11 OK); not pushed
- **Next item:** push and open the D2 PR. Then D3 (justification, shaping and shrink benchmarks; shaping cache only if
  they justify it)
- **Open problems:**
  - Fit (ADR 0026): no template can ask; 1.5 adds `valign` and minimum size to the model (version bump, migration).
    Overflow unreported; D2 not reviewed; shrink untested with tabs, hyphenation; its PDFs not checked in viewers
  - Hyphenation: pattern notices must ship, none added (ADR 0025); fixes not re-reviewed; copy and search in viewers
    unconfirmed; slower (D3); no `hyphenate` in inline marks, none for RTL; all five pattern sets bundled
  - Tabs: a right-stop field that does not fit wraps without its tab, leaving a contents page number at the left
    (ADR 0022); C2b fixes not re-reviewed; `tabs` PDF not confirmed in the three viewers
  - Text engine: C1, C2a fixes not re-reviewed; split `text/paragraph.ts` (1,018 lines); timing tests may fail on slow
    CI; no CJK justify; spaced and Arabic copy imperfect; huge RTL line crashes (`text/bidi.ts` `visualOrder`)
  - Corpus: `Hang`, `Hani`, `Hira`, `Kana`, `Zsye` need CFF or variable fonts (1.8). No italics or per-plugin goldens
  - Text: links (`text/service.ts:57`), decorations, sub/superscript, RTL cluster split across fonts
    (`text/itemize.ts:100`) rejected; Thai, Lao, Khmer, Myanmar need dictionaries; U+2028 resets direction (`text/break.ts:70`)
  - A mark after a space may change font; RTL above U+FFFF never drawn; unseeded property tests can fail
  - `.claude/settings.json:10` allows `bun run golden:*`, so the agent can run `golden:approve`: user to add a deny
  - Fonts: HarfBuzz objects freed late (memory grows, ADR 0018, 3.3) and every language tag kept (`text/shape.ts:158`);
    a wrong provider hash can give an unreadable PDF
  - Slice (ADR 0013): column `cell` rejected (`engine/src/resolve/runs.ts:50`, 2.4); registry type cast
    (`plugins/src/registry.ts:9`); long tables quadratic, no row limit (`plugins/src/table/data.ts:19`, 2.4/2.7)
  - Rejected until built: RTL tabs, lists, linked or `last` headers, body page numbers, keep-with-next (2.2), orphans,
    widows, inner flow rules, images, gradients, transparency. Taffy unused until 1.5. Render report (1.13): font
    warnings only, which `generatePdf` drops (`render/document.ts:397`, ADR 0015)
  - Canvas check misses sub-point shifts (`scripts/canvas-check.ts:31`). Display list lacks balance checks, a size
    limit (`display-list/src/binary.ts:259`). `TextError`, `LayoutError`, `PdfError` lack codes. TrueType only
  - pdfme: no real export tried (ADR 0008); import (3.10) needs a size limit; lacks vertical alignment, auto size,
    corner radius. Linter misses pattern-fill cycles; engine must skip cyclic and `expanded_*` components
  - Compose never run; 6 s test limit. Commands check only added values, no delete; PDF and HTML must enforce the
    link list; design doc needs model v2 changes
- **Decisions made this session:** ADR 0026 (`TextBox` on text `layout`: `valign`, `minSize`; engine only until 1.5)
- **Notes for next session:** fonts in `assets/fonts/manifest.json`; corpus in `tests/corpus`; ask before downloading;
  user approves goldens and pushes; branches with `--no-track`; agent cannot read `out/`, snapshots, `node_modules`;
  `PATH="$HOME/.bun/bin:$PATH"` (Bun 1.4.5, 1.4.4 pinned); pageloom-dev MCP path fixed (`23163cd`), not yet seen working
