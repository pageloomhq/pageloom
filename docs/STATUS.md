# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.12 Editor foundations E0 (1.12a hit testing and caret geometry, 1.12b layout cache)
- **State:** 1.1 to 1.12 built; 1.11 and 1.12 not yet reviewed. Branch `feat/1.12b-incremental` (17ff6d8) holds 1.9 to 1.12 in a
  chain (ancestors: 1.9b, 1.10a, 1.11a, 1.11b, 1.12a branches), not pushed, no PR. Docs branch `docs/opentempl-learnings`
  (12bacee, from `main`): OT.1 to OT.6, 4.15, 4.16, not pushed. The user's checks, unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf`
  and 1.9 `out/backgrounds.pdf` in three readers; `check:canvas` (over 12 min, stopped). `bun run golden` passes (33 cases)
- **Next item:** review 1.11 and 1.12 and open one PR for 1.9 to 1.12; then 1.13 Render report and benchmarks
- **Open problems:**
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency, optional content not copied; `color` and `image`
    backgrounds `render.unsupported` (`engine/src/resolve/page.ts`); canvas draws a grey sheet (`scripts/golden-cases.ts`); a file is
    parsed twice; encrypted, LZW, JBIG2 refused
  - Structure tree (ADR 0049-0051): links not elements; no `THead`, row headers, lists; `alt` not bindable. Writer: no PDF/A,
    PDF/UA (PR.12), attachment checksum, bleed or crop marks (2.1)
  - Pictures (ADR 0047): no marks, so underline and links stop at one; split `text/paragraph.ts` (over 1,200 lines). Images
    (ADR 0046): no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at write; tall picture in a padded
    container fails (`plugins/src/image/index.ts`, 2.2); large PNGs cost up to 18 s, 1.7 GB. 1.6: raise the module in
    `plugins/src/shared/symbol.ts` if scans fail; Japan Post unverified
  - Decide: currency code required? (`docs/design/model.md:139`); one-based item number; ADR 0034-40. Canvas repeat limit about 1 GB
    (`engine/src/render/repeated.ts:6`). Containers (ADR 0040, 0041): only a grid divides inside (2.2); no nested `stretch`;
    no row calculation, `groupBy`, `forEach`, `dataSchema`; links (ADR 0033) unconfirmed in viewers
  - Print-first, before PR.1: `print` may not depend on `plugins` (PR.2); `plan_status` ignores `PR.*`; `check:deps` bars Node in `src/server` (PR.10)
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5. Reviews owed: text C1, C2a, C2b, hyphenation
    (ADR 0025), fit D2. Text: no CJK justify, CFF, variable fonts, italics; huge RTL line crashes (`text/bidi.ts`); RTL cluster
    across fonts rejected (`text/itemize.ts:100`); Thai needs dictionaries; HarfBuzz freed late (ADR 0018)
  - Not built: paragraph splitting (2.2), lists, `last` headers, body page numbers, keep rules, `address` (2.9); `cell` rejected
    (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`); pdfme import (3.10) needs a size limit
    (ADR 0008); `.claude/settings.json:10` lets the agent run `golden:approve`
- **1.10 to 1.12 gaps:** nothing calls `checkRequires` at render time (3.2); third-party `x-vendor/name` blocks are refused at
  render (`engine/src/render/document.ts:342`); only profile `1` exists, so "side by side" is proved with a stand-in block
  (`render/profile.test.ts`); `renderPreview`, `validatePayload`, `htmlToTemplate` not in the API. Hit testing: lines of a block
  split across pages untested (no splitting block until 2.2), no Arabic lam-alef ligature test (font sets two glyphs), pictures in
  a line are not stops, `LineBox.map` cost unmeasured. Layout cache: expansion, validation, plugins and pagination still run per
  document; a new script resets it; glyph runs must stay read-only; untried with real plugins
- **Decisions made this session:** ADR 0055 (`requires`), 0056 (engine version, profiles, public API), 0057 (hit testing:
  `LineBox.map`, `createTextIndex`, positions `{ boxId, offset }`), 0058 (layout cache in the text service, not whole blocks)
- **Notes for next session:** ask before downloading; user approves goldens and pushes; branches with `--no-track`; `PATH="$HOME/.bun/bin:$PATH"`
  (1.4.5); the Read tool cannot open `out/` (render to the scratchpad); `bun run scripts/parse-pdf.ts <file>` checks a form
