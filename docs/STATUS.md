# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.5 Layout, slice L5 (`canvas` with push-down, `shape`, section `underlay`/`overlay`)
- **State:** 1.1 to 1.4 done. 1.5 built and committed on `feat/1.5-canvas`, not pushed; done once its PR merges
- **Next item:** 1.6 QR and barcodes (settle open questions first; a new dependency needs approval)
- **Open problems:**
  - Decide soon: currency code required? (`docs/design/model.md:139` fails to render); one-based item number; ADR 0034-40
  - Canvas (ADR 0044): repeat limit hit uses about 1 GB (`engine/src/render/repeated.ts:6`, set with worker memory);
    underlays laid out again per page; no rotation, `path` shapes or push-down check against pdfme; L5 fixes not re-reviewed
  - Containers (ADR 0040, 0041): only a grid divides inside (2.2); wide stacks, long `keyValue` lists divide
    quadratically (2.4/2.7); no nested `stretch`, container styles, inner flow rules; L2, L4 review fixes not re-reviewed
  - Resolver: no row calculation, `rowStyleWhen`, `groupBy` (2.4), section `when`/`forEach`, `amountInWords`, `dataSchema`
  - Links (ADR 0033), marks: unconfirmed in viewers; untagged; underline stops at tabs; IDN not punycode; no `highlight`,
    `outline`, `shadow`; headers, repeated rows not link targets
  - Print-first, before PR.1: `print` may not depend on `plugins` (no tables, PR.2); `plan_status` ignores `PR.*` and
    track order; `check:deps` bars Node in `src/server` (PR.10); caller `fetch` vs SSRF fetcher; add-ons have no rules
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5 (1.4.4 pinned); field formats not compared
    on pinned Bun; `now` takes no marks. PDF writing dominates speed (ADR 0027, 1.8/1.13)
  - Hyphenation (ADR 0025): pattern notices not added; copy and search unconfirmed; none for RTL. Tabs (ADR 0022): a
    right-stop field that does not fit loses its tab. Reviews owed: text C1, C2a, C2b, hyphenation, fit D2 fixes
  - Text engine: split `text/paragraph.ts` (1,127 lines); slow CI may fail timing tests; no CJK justify; spaced and
    Arabic copy imperfect; huge RTL line crashes (`text/bidi.ts` `visualOrder`); no CFF, variable fonts, italics (1.8)
  - Text: RTL cluster across fonts rejected (`text/itemize.ts:100`); Thai, Lao, Khmer, Myanmar need dictionaries;
    U+2028 resets direction (`text/break.ts:70`); RTL above U+FFFF not drawn; a mark may change font after a space;
    unseeded tests can fail; `.claude/settings.json:10` allows the agent to run `golden:approve`
  - Fonts: HarfBuzz freed late (ADR 0018, 3.3), language tags kept (`text/shape.ts:212`); a wrong provider hash can give
    an unreadable PDF; warnings dropped (ADR 0015). Slice (ADR 0013): `cell` rejected (`engine/src/resolve/runs.ts:74`,
    2.4); registry type cast; long tables quadratic (`plugins/src/table/data.ts:13`, 2.4/2.7). TrueType only
  - Not built: paragraph splitting (`render.block_too_tall`, 2.2), RTL tabs, lists, linked or `last` headers, body page
    numbers, number styles, keep rules, orphans, widows, images, flow `shape`, `address` (2.9), gradients, transparency
  - Design doc needs model v2 changes; canvas check misses sub-point shifts (`scripts/canvas-check.ts:31`); display list
    lacks balance checks and size limit (`display-list/src/binary.ts:259`); `TextError`, `LayoutError`, `PdfError` no codes
  - pdfme (ADR 0008): no real export tried; import (3.10) needs a size limit; gaps in alignment, auto size, radius.
    Linter misses pattern-fill cycles; Compose never run; commands have no delete; HTML must enforce the link list
- **Decisions made this session:** ADR 0044: opt-in push-down, `frameHeight`, repeat caps (5M glyphs, 500k boxes)
- **Notes for next session:** ask before downloading; user approves goldens and pushes; branches with `--no-track`;
  fonts in `assets/fonts/manifest.json`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5, 1.4.4 pinned); corpus in `tests/corpus`
