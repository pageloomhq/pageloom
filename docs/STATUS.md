# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.4 Resolver, slice R2 (computed values, field formats, both in fields and tables)
- **State:** 1.4 in progress (`plan_status` shows it done: ignore). R1 merged (PR #42). R2 on `feat/1.4-bindings`
  (`28b8a8a` to `6c65b49` and this handoff; golden `invoice-values` approved; reviewed, fixes in); not pushed
- **Next item:** `golden` (not run since R2 fixes), push, R2 PR. Then R3 (`if`, `repeat`), R4 (`styleWhen`, components)
- **Open problems:**
  - Decide: currency code required? Design example omits it (`docs/design/model.md:138`), so it fails to render
  - R2: review fixes not re-reviewed; no per-row calculation (2.4); `amountInWords` unbuilt; bare `$root` skips computed
    values (ADR 0035); full `check:canvas` never finished locally (slow at `text-shrink`). R3 needs unique repeated IDs
  - Links (ADR 0033 proposed): clicking unconfirmed; not tagged; IDN not punycode; headers, repeated rows not targets
  - Marks: not confirmed in viewers; underline stops at tabs; strokes not tagged; `highlight`, `outline`, `shadow` rejected
  - Print-first, before PR.1: `print` may not depend on `plugins` (no tables, PR.2); `plan_status` ignores `PR.*` and
    track order; `check:deps` bars Node in `src/server` (PR.10); caller `fetch` vs SSRF fetcher; add-ons have no rules
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5 (1.4.4 pinned); field formats not compared
    on pinned Bun; `now` takes no marks. PDF writing dominates speed (ADR 0027, 1.8/1.13)
  - Hyphenation (ADR 0025): pattern notices not added; copy and search unconfirmed; none for RTL; all five sets bundled
  - Tabs (ADR 0022): a right-stop field that does not fit loses its tab; `tabs` PDF not confirmed in viewers. Reviews
    owed: text C1, C2a, C2b, hyphenation and B, C fixes, fit D2 (no template can ask for fit until 1.5)
  - Text engine: split `text/paragraph.ts` (1,127 lines); slow CI may fail timing tests; no CJK justify; spaced and
    Arabic copy imperfect; huge RTL line crashes (`text/bidi.ts` `visualOrder`); no CFF, variable fonts, italics (1.8)
  - Text: RTL cluster across fonts rejected (`text/itemize.ts:100`); Thai, Lao, Khmer, Myanmar need dictionaries;
    U+2028 resets direction (`text/break.ts:70`); RTL above U+FFFF not drawn; a mark may change font after a space;
    unseeded tests can fail; `.claude/settings.json:10` allows the agent to run `golden:approve`
  - Fonts: HarfBuzz objects freed late (ADR 0018, 3.3), language tags kept (`text/shape.ts:212`); wrong provider hash can
    give an unreadable PDF. Render warnings dropped by `generatePdf` (`render/document.ts:414`, ADR 0015)
  - Slice (ADR 0013): `cell` rejected (`engine/src/resolve/runs.ts:61`, 2.4); registry type cast
    (`plugins/src/registry.ts:9`); long tables quadratic (`plugins/src/table/data.ts:19`, 2.4/2.7). TrueType only
  - Rejected until built: splitting a paragraph across pages (`render.block_too_tall`, 2.2), RTL tabs, lists, linked or
    `last` headers, body page numbers, number styles, keep rules, orphans, widows, images, gradients, transparency
  - Design doc needs model v2 changes; canvas check misses sub-point shifts (`scripts/canvas-check.ts:31`); display list
    lacks balance checks and size limit (`display-list/src/binary.ts:259`); `TextError`, `LayoutError`, `PdfError` no codes
  - pdfme (ADR 0008): no real export tried; import (3.10) needs a size limit; gaps in alignment, auto size, radius.
    Linter misses pattern-fill cycles; Compose never run; commands have no delete; HTML must enforce the link list
- **Decisions made this session:** ADR 0034 to 0037 (expressions, computed, formats, plugin values), all proposed
- **Notes for next session:** fonts in `assets/fonts/manifest.json`; corpus in `tests/corpus`; ask before downloading;
  user approves goldens and pushes; branches with `--no-track`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5, 1.4.4 pinned)
