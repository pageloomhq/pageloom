# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.11 Public API, versioning, compatibility profiles (1.11a version and profiles, 1.11b public entry and switches)
- **State:** 1.1 to 1.11 built; 1.11 not yet reviewed. Branch `feat/1.11b-public-api` (e122153) holds 1.9, 1.10 and 1.11 in a chain
  (1.9b, 1.10a, 1.11a branches are its ancestors), not pushed, no PR. Docs branch `docs/opentempl-learnings` (12bacee, from
  `main`): OT.1 to OT.6, 4.15, 4.16, not pushed. The user's checks, unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf` in three
  readers; 1.9 `out/backgrounds.pdf` in three readers, `check:canvas` (over 12 min, stopped). `bun run golden` passes
- **Next item:** review 1.11 and open one PR for 1.9 to 1.11; then 1.12 Editor foundations E0 (hit tests in mixed English/Arabic)
- **Open problems:**
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency group, optional content not copied; `color` and
    `image` backgrounds `render.unsupported` (`engine/src/resolve/page.ts`); canvas draws a grey sheet, so `backgrounds` is
    out of `CANVAS_CASES` (`scripts/golden-cases.ts`); a file is parsed twice; encrypted, LZW, JBIG2 refused; format 3 has no size limit
  - Structure tree (ADR 0049 to 0051): links are not elements; no `THead`, row headers, lists; render drops linter warnings;
    `alt` cannot be bound to data. Writer: no attachment checksum, PDF/A, PDF/UA (PR.12), bleed or crop marks (2.1)
  - Pictures (ADR 0047): no marks, so underline and links stop at one; M4 fixes not re-reviewed; split `text/paragraph.ts`
    (over 1,100 lines). Images (ADR 0046): no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at
    write; tall picture in a padded container fails (`plugins/src/image/index.ts`, 2.2); large PNGs cost up to 18 s, 1.7 GB.
    1.6: raise the module in `plugins/src/shared/symbol.ts` if scans fail; Japan Post unverified
  - Decide: currency code required? (`docs/design/model.md:139`); one-based item number; ADR 0034-40; canvas repeat limit
    about 1 GB (`engine/src/render/repeated.ts:6`). Containers (ADR 0040, 0041): only a grid divides inside (2.2); long lists
    quadratic (2.4/2.7); no nested `stretch`; resolver: no row calculation, `groupBy`, `forEach`, `dataSchema`; links (ADR 0033) unconfirmed in viewers
  - Print-first, before PR.1: `print` may not depend on `plugins` (PR.2); `plan_status` ignores `PR.*`; `check:deps` bars Node in `src/server` (PR.10)
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5. Reviews owed: text C1, C2a, C2b, hyphenation
    (ADR 0025), fit D2. Text: no CJK justify, CFF, variable fonts, italics; huge RTL line crashes (`text/bidi.ts`); RTL
    cluster across fonts rejected (`text/itemize.ts:100`); Thai needs dictionaries; HarfBuzz freed late (ADR 0018)
  - Not built: paragraph splitting (2.2), lists, `last` headers, body page numbers, keep rules, `address` (2.9); `cell` rejected
    (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`); pdfme import (3.10) needs a size
    limit (ADR 0008); `.claude/settings.json:10` lets the agent run `golden:approve`
- **1.10 and 1.11 gaps:** nothing calls `checkRequires` at render time (backend 3.2); the engine refuses third-party
  `x-vendor/name` blocks at render (`engine/src/render/document.ts:342`); only profile `1` exists, so "two engine versions side
  by side" is proved for the mechanism with a stand-in block (`render/profile.test.ts`), not for two builds; `renderPreview`
  (1.12), `validatePayload` (2.9), `htmlToTemplate` (3.9) not in the API; which `pdf.*` codes callers see is open
- **Decisions made this session:** ADR 0055 (`requires`, validated first, damaged records refused), 0056 (engine version `0.1.0`;
  profiles are frozen switch sets chosen by `options.profile`; plugins read `ctx.switches`; `index.ts` is the public API,
  `internal.ts` the rest). Earlier: ADR 0053 (parser limits), 0054 (backgrounds, display list format 3)
- **Notes for next session:** ask before downloading (W-9 came from irs.gov at the user's word); user approves goldens and
  pushes; branches with `--no-track`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5, 1.4.4 pinned); corpus in `tests/corpus`; the
  Read tool cannot open `out/` (render to the scratchpad); `bun run scripts/parse-pdf.ts <file>` checks a form
