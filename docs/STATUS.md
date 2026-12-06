# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.7 Images I0, last part (M4): pictures in a line of text (ADR 0047), reviewed and fixed
- **State:** 1.1 to 1.5 done. 1.6 merged (PR #51), check unconfirmed (scan at 100% and 50%). 1.7 merged to M3
  (PR #52); M4 is on `feat/1.7-inline-images`, committed, not pushed, so 1.7 is done once that merges
- **Next item:** 1.8 PDF writer: subset CID fonts, ToUnicode, links, metadata, structure tree, page boxes (plan first)
- **Open problems:**
  - Pictures in text (ADR 0047): no marks, so underline and links stop at one; no `alt` until 1.8; M4 fixes not
    re-reviewed; the hardest code is `text/paragraph.ts` (over 1,100 lines, split it)
  - Images (ADR 0046): no SVG (build separately), web or base64 sources (I2), `maxDpi`/`adjust` (I3); `alt` unwritten
    (1.8); damaged PNG data found only while writing; cut-short JPEG draws grey; M2/M3 fixes not re-reviewed
  - Images: tall picture in a padded container fails (`plugins/src/image/index.ts`, 2.2); large PNGs cost up to 18 s
    and 1.7 GB each; EXIF and colour profiles ignored; only `bun run generate` and goldens read `assets/` folders
  - 1.6: scan the three code goldens by phone (raise the module in `plugins/src/shared/symbol.ts` if prints fail);
    Japan Post unverified (`plugins/src/barcode/index.ts`); B3 fixes not re-reviewed (ADR 0045)
  - Decide: currency code required? (`docs/design/model.md:139` fails to render); one-based item number; ADR 0034-40
  - Canvas (ADR 0044): repeat limit uses about 1 GB (`engine/src/render/repeated.ts:6`); underlays laid out per page
  - Containers (ADR 0040, 0041): only a grid divides inside (2.2); long lists divide quadratically (2.4/2.7); no nested
    `stretch`, container styles, inner flow rules. Resolver: no row calculation, `groupBy` (2.4), `forEach`, `dataSchema`
  - Links (ADR 0033), marks: unconfirmed in viewers; untagged; underline stops at tabs; IDN not punycode; no `highlight`
  - Print-first, before PR.1: `print` may not depend on `plugins` (PR.2); `plan_status` ignores `PR.*` and track order;
    `check:deps` bars Node in `src/server` (PR.10); caller `fetch` vs SSRF fetcher; add-ons have no rules
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5 (1.4.4 pinned). Hyphenation (ADR 0025):
    notices not added. PDF writing dominates speed (ADR 0027). Reviews owed: text C1, C2a, C2b, hyphenation, fit D2
  - Text: no CJK justify, CFF, variable fonts, italics (1.8); huge RTL line crashes (`text/bidi.ts`); RTL cluster
    across fonts rejected (`text/itemize.ts:100`); Thai and others need dictionaries
  - Fonts: HarfBuzz freed late (ADR 0018); wrong provider hash can break a PDF; warnings dropped (ADR 0015). Slice:
    `cell` rejected (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`)
  - Not built: paragraph splitting (2.2), lists, `last` headers, body page numbers, keep rules, `address` (2.9)
  - Design doc needs model v2 changes; canvas check misses sub-point shifts; display list has no size limit; pdfme
    import (3.10) needs one (ADR 0008); `.claude/settings.json:10` allows the agent to run `golden:approve`
- **Decisions made this session:** ADR 0045 (codes), 0046 (images: 500 distinct, 100 MP, 100 MB; assets only), 0047
  (a picture in text is one placeholder character with a blank glyph; lines carry `images`)
- **Notes for next session:** ask before downloading; user approves goldens and pushes; branches with `--no-track`;
  fonts in `assets/fonts/manifest.json`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5, 1.4.4 pinned); corpus in `tests/corpus`
