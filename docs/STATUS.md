# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.8 PDF writer: metadata, structure tree, tables, alt text, attachments (W1 to W5), reviewed
- **State:** 1.1 to 1.7 done. 1.6's scan check unconfirmed. 1.8 built on `feat/1.8-writer`, committed, not pushed; its
  check (three readers open `out/w5.pdf`, copy text works) is the user's and unconfirmed
- **Next item:** 1.9 Parser and background pages (check: real government forms; hostile input; plan first)
- **Open problems:**
  - Structure tree (ADR 0049 to 0051): links are not elements (needs tags inside lines); no `THead`, row headers,
    lists; render drops linter warnings, so `lint.image_alt` shows only in an editor; `alt` cannot be bound to data
  - Writer: no attachment checksum, PDF/A or PDF/UA (output intent, title and language lint) (PR.12); no bleed or
    crop marks in page boxes (2.1); display list is format 2 (`docs/design/contracts.md`)
  - Pictures in text (ADR 0047): no marks, so underline and links stop at one; M4 fixes not re-reviewed; split
    `text/paragraph.ts` (over 1,100 lines)
  - Images (ADR 0046): no SVG, web or base64 sources (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at write;
    tall picture in a padded container fails (`plugins/src/image/index.ts`, 2.2); large PNGs cost up to 18 s, 1.7 GB
  - 1.6: scan the three code goldens by phone (raise the module in `plugins/src/shared/symbol.ts` if prints fail);
    Japan Post unverified (`plugins/src/barcode/index.ts`); B3 fixes not re-reviewed (ADR 0045)
  - Decide: currency code required? (`docs/design/model.md:139` fails to render); one-based item number; ADR 0034-40.
    Canvas (ADR 0044): repeat limit uses about 1 GB (`engine/src/render/repeated.ts:6`)
  - Containers (ADR 0040, 0041): only a grid divides inside (2.2); long lists divide quadratically (2.4/2.7); no nested
    `stretch`, container styles, inner flow rules. Resolver: no row calculation, `groupBy` (2.4), `forEach`, `dataSchema`
  - Links (ADR 0033), marks: unconfirmed in viewers; underline stops at tabs; IDN not punycode; no `highlight`
  - Print-first, before PR.1: `print` may not depend on `plugins` (PR.2); `plan_status` ignores `PR.*` and track order;
    `check:deps` bars Node in `src/server` (PR.10); caller `fetch` vs SSRF fetcher; add-ons have no rules
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5 (1.4.4 pinned). Hyphenation (ADR 0025):
    notices not added. PDF writing dominates speed (ADR 0027). Reviews owed: text C1, C2a, C2b, hyphenation, fit D2
  - Text: no CJK justify, CFF, variable fonts, italics; huge RTL line crashes (`text/bidi.ts`); RTL cluster across
    fonts rejected (`text/itemize.ts:100`); Thai and others need dictionaries. Fonts: HarfBuzz freed late (ADR 0018)
  - Not built: paragraph splitting (2.2), lists, `last` headers, body page numbers, keep rules, `address` (2.9);
    `cell` rejected (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`)
  - Design doc needs model v2 changes; canvas check misses sub-point shifts; display list has no size limit; pdfme
    import (3.10) needs one (ADR 0008); `.claude/settings.json:10` allows the agent to run `golden:approve`
- **Decisions made this session:** ADR 0048 (metadata, `PrintScaling None`, page boxes, dates from `now`), 0049 (tree:
  500,000 elements, 2,000,000 marks), 0050 (table tags, display list v2), 0051 (alt: no alt is an artifact), 0052
  (attachments: 100 files, 20 MB each, 100 MB total)
- **Notes for next session:** ask before downloading; user approves goldens and pushes; branches with `--no-track`;
  fonts in `assets/fonts/manifest.json`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5, 1.4.4 pinned); corpus in `tests/corpus`
