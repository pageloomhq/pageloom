# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.3 Runs, part C (links to addresses and to blocks)
- **State:** 1.3 in progress; 1.1, 1.2 done. A, B merged (PR #37, #39, review fixes #40). C done on `feat/1.3-links`
  (`2fbabc6` to `0851a8d` and this handoff; goldens `links`, `link-blocks` approved; reviewed, fixes in); not pushed.
  Left: D inline images. Print-first track adopted (ADR 0029)
- **Next item:** golden, canvas and identity checks (not run since C review fixes), push, C PR. Then D (needs 1.7?)
- **Open problems:**
  - Links (ADR 0033 proposed): clicking not confirmed in viewers; not tagged; IDN written
    percent-encoded, not punycode; headers and repeated rows cannot be targets
  - Marks: not confirmed in viewers; underline stops at tabs; strokes not tagged; `highlight`, `outline`, `shadow` rejected
  - Print-first, before PR.1: `print` may not depend on `plugins` (no tables, PR.2); `plan_status` ignores `PR.*` and
    track order; `check:deps` bars Node in `src/server` (PR.10); caller `fetch` vs SSRF fetcher; add-ons have no rules
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5 (1.4.4 pinned); field formats rejected
    (`engine/src/resolve/runs.ts:35`, 1.4); `now` takes no marks. PDF writing dominates speed (ADR 0027, 1.8/1.13)
  - Hyphenation (ADR 0025): pattern notices not added; copy and search unconfirmed; none for RTL; all five sets bundled
  - Tabs (ADR 0022): a right-stop field that does not fit loses its tab; `tabs` PDF not confirmed in viewers. Reviews
    owed: text C1, C2a, C2b, hyphenation and B, C fixes, fit D2 (no template can ask for fit until 1.5)
  - Text engine: split `text/paragraph.ts` (1,127 lines); slow CI may fail timing tests; no CJK justify; spaced and
    Arabic copy imperfect; huge RTL line crashes (`text/bidi.ts` `visualOrder`); no CFF, variable fonts, italics (1.8)
  - Text: RTL cluster across fonts rejected (`text/itemize.ts:100`); Thai, Lao, Khmer, Myanmar need dictionaries;
    U+2028 resets direction (`text/break.ts:70`); RTL above U+FFFF not drawn; a mark may change font after a space
  - Unseeded tests can fail; `.claude/settings.json:10` allows the agent to run `golden:approve`
  - Fonts: HarfBuzz objects freed late (ADR 0018, 3.3), language tags kept (`text/shape.ts:212`); wrong provider hash can
    give an unreadable PDF. Render warnings dropped by `generatePdf` (`render/document.ts:411`, ADR 0015)
  - Slice (ADR 0013): column `cell` rejected (`engine/src/resolve/runs.ts:59`, 2.4); registry type cast
    (`plugins/src/registry.ts:9`); long tables quadratic (`plugins/src/table/data.ts:19`, 2.4/2.7)
  - Rejected until built: splitting a paragraph across pages (`render.block_too_tall`, 2.2), RTL tabs, lists,
    linked or `last` headers, body page numbers, number styles, keep rules, orphans, widows, images, gradients,
    transparency. Taffy unused until 1.5. TrueType only
  - Design doc needs model v2 changes; canvas check misses sub-point shifts (`scripts/canvas-check.ts:31`); display list
    lacks balance checks and size limit (`display-list/src/binary.ts:259`); `TextError`, `LayoutError`, `PdfError` no codes
  - pdfme (ADR 0008): no real export tried; import (3.10) needs a size limit; gaps in alignment, auto size, radius.
    Linter misses pattern-fill cycles; Compose never run; commands have no delete; HTML must enforce the link list
- **Decisions made this session:** ADR 0033 link addresses, annotations and block targets (proposed)
- **Notes for next session:** fonts in `assets/fonts/manifest.json`; corpus in `tests/corpus`; ask before downloading;
  user approves goldens and pushes; branches with `--no-track`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5, 1.4.4 pinned)
