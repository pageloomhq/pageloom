# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.3 Runs, part B (underline, strike, super/subscript, run `hyphenate`)
- **State:** 1.3 in progress; 1.1, 1.2 done. A merged (PR #37). B done on `feat/1.3-marks` (`53b1ace` to `5430ca2` and
  this handoff; goldens `decorations`, `super-sub` approved); not pushed. Left: C links, D inline images.
  Print-first track adopted (ADR 0029, PR #38 merged)
- **Next item:** run `bun run golden` (full run not done since B2), push, open the B PR. Then C, D (1.7?)
- **Open problems:**
  - Marks (ADR 0030, 0031 proposed): B not reviewed or confirmed in viewers; gap cost not measured; underline stops at
    tabs; strokes not tagged; `highlight`, `outline`, `shadow` rejected
  - Print-first, before PR.1: `print` may not depend on `plugins` (no tables, PR.2); `plan_status` ignores `PR.*` and
    track order; `check:deps` bars Node in `src/server` (PR.10); caller `fetch` vs SSRF fetcher; add-ons have no rules
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5 (1.4.4 pinned); field formats rejected
    (`engine/src/resolve/runs.ts:35`, 1.4); `now` takes no marks. PDF writing dominates speed (ADR 0027, 1.8/1.13)
  - Hyphenation: pattern notices not added (ADR 0025); copy and search unconfirmed; none for RTL; all five sets bundled
  - Tabs (ADR 0022): a right-stop field that does not fit loses its tab; `tabs` PDF not confirmed in viewers
  - Reviews owed: text C1, C2a, C2b fixes, hyphenation fixes, fit D2 (no template can ask for fit until 1.5)
  - Text engine: split `text/paragraph.ts` (1,072 lines); slow CI may fail timing tests; no CJK justify; spaced and
    Arabic copy imperfect; huge RTL line crashes (`text/bidi.ts` `visualOrder`); no CFF, variable fonts, italics (1.8)
  - Text: links (`text/service.ts:66`, `draw/draw.ts:56`) and RTL cluster across fonts (`text/itemize.ts:100`) rejected;
    Thai, Lao, Khmer, Myanmar need dictionaries; U+2028 resets direction (`text/break.ts:70`); RTL above U+FFFF not drawn
  - A mark may change font after a space; unseeded tests can fail; `.claude/settings.json:10` lets the agent run
    `golden:approve`: user to add a deny
  - Fonts: HarfBuzz objects freed late (ADR 0018, 3.3), language tags kept (`text/shape.ts:210`); wrong provider hash can
    give an unreadable PDF. Render warnings dropped by `generatePdf` (`render/document.ts:399`, ADR 0015)
  - Slice (ADR 0013): column `cell` rejected (`engine/src/resolve/runs.ts:59`, 2.4); registry type cast
    (`plugins/src/registry.ts:9`); long tables quadratic (`plugins/src/table/data.ts:19`, 2.4/2.7)
  - Rejected until built: RTL tabs, lists, linked or `last` headers, body page numbers, number styles, keep rules,
    orphans, widows, images, gradients, transparency. Taffy unused until 1.5. TrueType only
  - Design doc needs model v2 changes; canvas check misses sub-point shifts (`scripts/canvas-check.ts:31`); display list
    lacks balance checks and size limit (`display-list/src/binary.ts:259`); `TextError`, `LayoutError`, `PdfError` no codes
  - pdfme (ADR 0008): no real export tried; import (3.10) needs a size limit; gaps in alignment, auto size, radius.
    Linter misses pattern-fill cycles; Compose never run; commands have no delete; PDF and HTML must enforce link list
- **Decisions made this session:** ADR 0029 print-first, 0030 underline gaps, 0031 script sizing, 0032 optional fields
- **Notes for next session:** fonts in `assets/fonts/manifest.json`; corpus in `tests/corpus`; ask before downloading;
  user approves goldens and pushes; branches with `--no-track`; agent cannot read `out/`, snapshots, `node_modules`;
  `PATH="$HOME/.bun/bin:$PATH"` (Bun 1.4.5, 1.4.4 pinned)
