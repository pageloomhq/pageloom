# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.9 Parser and background pages (1.9a parser, 1.9b backgrounds), built, reviewed twice
- **State:** 1.1 to 1.8 done. 1.9 is on `feat/1.9b-background` (holds 1.9a), last commit 613b855, not pushed (the agent's
  push is denied: the user pushes). The user's checks, unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf` in three readers; 1.9
  `out/backgrounds.pdf` in three readers, `check:canvas` (over 12 min, stopped). `tests/golden/backgrounds/snapshots` is
  there but uncommitted. Only real form tried: IRS W-9 (scratchpad, not in `tests/corpus`); it filled correctly
- **Next item:** 1.10 Plugin system (check: a new block touches one folder), once 1.9's checks are confirmed
- **Open problems:**
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency group, optional content not copied; `color` and
    `image` backgrounds `render.unsupported` (`engine/src/resolve/page.ts`); canvas draws a grey sheet, so `backgrounds` is
    out of `CANVAS_CASES` (`scripts/golden-cases.ts`); a file is parsed twice; encrypted, LZW, JBIG2 refused; `pdf.*` codes
    join the catalog with 1.10. Display list is format 3 (`docs/design/contracts.md`) with no size limit
  - Structure tree (ADR 0049 to 0051): links are not elements; no `THead`, row headers, lists; render drops linter warnings;
    `alt` cannot be bound to data. Writer: no attachment checksum, PDF/A, PDF/UA (PR.12), bleed or crop marks (2.1)
  - Pictures (ADR 0047): no marks, so underline and links stop at one; M4 fixes not re-reviewed; split `text/paragraph.ts`
    (over 1,100 lines). Images (ADR 0046): no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at
    write; tall picture in a padded container fails (`plugins/src/image/index.ts`, 2.2); large PNGs cost up to 18 s, 1.7 GB.
    1.6: raise the module in `plugins/src/shared/symbol.ts` if scans fail; Japan Post unverified; B3 not re-reviewed
  - Decide: currency code required? (`docs/design/model.md:139`); one-based item number; ADR 0034-40. Canvas repeat limit
    uses about 1 GB (`engine/src/render/repeated.ts:6`)
  - Containers (ADR 0040, 0041): only a grid divides inside (2.2); long lists divide quadratically (2.4/2.7); no nested
    `stretch`; resolver: no row calculation, `groupBy`, `forEach`, `dataSchema`. Links (ADR 0033): unconfirmed in viewers;
    underline stops at tabs; IDN not punycode
  - Print-first, before PR.1: `print` may not depend on `plugins` (PR.2); `plan_status` ignores `PR.*`; `check:deps` bars Node in `src/server` (PR.10)
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5. Reviews owed: text C1, C2a, C2b, hyphenation
    (ADR 0025), fit D2. Text: no CJK justify, CFF, variable fonts, italics; huge RTL line crashes (`text/bidi.ts`); RTL
    cluster across fonts rejected (`text/itemize.ts:100`); Thai needs dictionaries; HarfBuzz freed late (ADR 0018)
  - Not built: paragraph splitting (2.2), lists, `last` headers, body page numbers, keep rules, `address` (2.9); `cell`
    rejected (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`); pdfme import (3.10)
    needs a size limit (ADR 0008); `.claude/settings.json:10` allows the agent to run `golden:approve`
- **Decisions made this session:** ADR 0053 (parser: scope, codes, limits: 20 MB, 1,000,000 objects, 100:1, 64 MB a stream,
  100,000 pages, 50 million steps; encrypted refused), 0054 (backgrounds: 1:1 from the top-left, `perPage` per section,
  display list format 3, copied before the first byte, 32 MB of copied text)
- **Notes for next session:** ask before downloading (W-9 came from irs.gov at the user's word); user approves goldens and
  pushes; branches with `--no-track`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5, 1.4.4 pinned); corpus in `tests/corpus`; the
  Read tool cannot open `out/` (render to the scratchpad); `bun run scripts/parse-pdf.ts <file>` checks a form
