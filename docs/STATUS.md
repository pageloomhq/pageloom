# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.6 QR and barcodes: `qr`, `barcode` (2D kinds, then linear kinds with readable text)
- **State:** 1.1 to 1.5 done. 1.6 built on `feat/1.6-barcodes`, not pushed; its check (scan at 100% and 50%) unconfirmed
- **Next item:** 1.7 Images I0, as blocks and as inline image runs, once 1.6 is scanned and merged
- **Open problems:**
  - 1.6: scan the three code goldens by phone; some did not decode rendered at 50% (if prints fail, raise the module in
    `plugins/src/shared/symbol.ts`). Japan Post unverified (`plugins/src/barcode/index.ts:40`); B3 fixes not re-reviewed
  - Codes (ADR 0045): no grouped EAN text, ITF bearer bars or GS1 `(` escape; 6,000 short QR codes fit; 22 s, 650 MB
  - Decide: currency code required? (`docs/design/model.md:139` fails to render); one-based item number; ADR 0034-40
  - Canvas (ADR 0044): repeat limit uses about 1 GB (`engine/src/render/repeated.ts:6`); underlays laid out per page
  - Containers (ADR 0040, 0041): only a grid divides inside (2.2); long lists divide quadratically (2.4/2.7); no nested
    `stretch`, container styles, inner flow rules. Resolver: no row calculation, `groupBy` (2.4), `forEach`, `dataSchema`
  - Links (ADR 0033), marks: unconfirmed in viewers; untagged; underline stops at tabs; IDN not punycode; no `highlight`
  - Print-first, before PR.1: `print` may not depend on `plugins` (PR.2); `plan_status` ignores `PR.*` and track order;
    `check:deps` bars Node in `src/server` (PR.10); caller `fetch` vs SSRF fetcher; add-ons have no rules
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5 (1.4.4 pinned). Hyphenation (ADR 0025):
    notices not added. PDF writing dominates speed (ADR 0027). Reviews owed: text C1, C2a, C2b, hyphenation, fit D2
  - Text: split `text/paragraph.ts`; no CJK justify, CFF, variable fonts, italics (1.8); huge RTL line crashes
    (`text/bidi.ts`); RTL cluster across fonts rejected (`text/itemize.ts:100`); Thai and others need dictionaries
  - Fonts: HarfBuzz freed late (ADR 0018); wrong provider hash can break a PDF; warnings dropped (ADR 0015). Slice:
    `cell` rejected (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`)
  - Not built: paragraph splitting (2.2), lists, `last` headers, body page numbers, keep rules, images, `address` (2.9)
  - Design doc needs model v2 changes; canvas check misses sub-point shifts; display list has no size limit; pdfme
    import (3.10) needs one (ADR 0008); `.claude/settings.json:10` allows the agent to run `golden:approve`
- **Decisions made this session:** ADR 0044 (canvas). ADR 0045: `@bwip-js/generic` 4.11.4, `zxing-wasm` 3.1.7 (tests);
  at most 6,000 codes, 200,000 value bytes, 5M path segments; `symbol` resource. CI canvas check in three jobs
- **Notes for next session:** ask before downloading; user approves goldens and pushes; branches with `--no-track`;
  fonts in `assets/fonts/manifest.json`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5, 1.4.4 pinned); corpus in `tests/corpus`
