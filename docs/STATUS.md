# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.13 Render report and benchmarks (1.13a report, 1.13b corpus and budgets); Phase 1 is now built
- **State:** 1.1 to 1.13 built; 1.11, 1.12 and 1.13 not yet reviewed. Branch `feat/1.13b-bench` (a20536c) holds 1.9 to 1.13 in a
  chain (ancestors: 1.9b, 1.10a, 1.11a, 1.11b, 1.12a, 1.12b, 1.13a branches), not pushed, no PR. Docs branch
  `docs/opentempl-learnings` (12bacee, from `main`): OT.1 to OT.6, 4.15, 4.16, not pushed. The user's checks, unconfirmed: 1.6
  phone scan; 1.8 `out/w5.pdf` and 1.9 `out/backgrounds.pdf` in three readers; `check:canvas` (over 12 min, stopped); the new
  `bench` CI job has not run. `bun run golden` passes (33 cases); `bun run check:bench` passes here
- **Next item:** review 1.11 to 1.13 and open one PR for 1.9 to 1.13; then 2.1 Sections and page setup
- **Open problems:**
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency, optional content not copied; `color`, `image` backgrounds
    `render.unsupported` (`engine/src/resolve/page.ts`); canvas draws a grey sheet (`scripts/golden-cases.ts`); a file is parsed twice
  - Structure tree (ADR 0049-0051): links not elements; no `THead`, row headers, lists; `alt` not bindable. Writer: no PDF/A, PDF/UA
    (PR.12), bleed or crop marks (2.1)
  - Pictures (ADR 0047): no marks, so underline and links stop at one; split `text/paragraph.ts` (over 1,200 lines). Images (ADR 0046):
    no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at write; tall picture in a padded container fails
    (`plugins/src/image/index.ts`, 2.2); large PNGs cost up to 18 s, 1.7 GB. 1.6: raise `plugins/src/shared/symbol.ts` module if scans fail
  - Decide: currency code required? (`docs/design/model.md:139`); one-based item number; ADR 0034-40. Canvas repeat limit about 1 GB
    (`engine/src/render/repeated.ts:6`). Containers (ADR 0040, 0041): only a grid divides inside (2.2); no nested `stretch`; no row
    calculation, `groupBy`, `forEach`, `dataSchema`; links (ADR 0033) unconfirmed in viewers
  - Print-first, before PR.1: `print` may not depend on `plugins` (PR.2); `plan_status` ignores `PR.*`; `check:deps` bars Node in `src/server` (PR.10)
  - Formats (ADR 0028): `check:format` not in CI; `now` golden from Bun 1.4.5. Reviews owed: text C1, C2a, C2b, hyphenation (ADR 0025),
    fit D2. Text: no CJK justify, CFF, variable fonts, italics; huge RTL line crashes (`text/bidi.ts`); RTL cluster across fonts
    rejected (`text/itemize.ts:100`); Thai needs dictionaries; HarfBuzz freed late (ADR 0018)
  - Not built: paragraph splitting (2.2), lists, `last` headers, body page numbers, keep rules, `address` (2.9); `cell` rejected
    (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`); pdfme import needs a size limit (ADR 0008);
    `.claude/settings.json:10` lets the agent run `golden:approve`
- **1.10 to 1.13 gaps:** nothing calls `checkRequires` at render time (3.2); third-party `x-vendor/name` blocks are refused at
  render (`engine/src/render/document.ts:342`); only profile `1` exists, so "side by side" is proved with a stand-in block; no
  `renderPreview`, `validatePayload`, `htmlToTemplate`. Hit testing: split blocks, lam-alef and `LineBox.map` cost untested.
  Layout cache: whole-document steps still run; a script entering or leaving resets it. Report: keep rules, scaled images and
  overflow are not detected, so `adjustments` is not complete; shrunk text only tried with a stand-in. Bench: budgets other than
  the invoice's 100 ms are provisional; times from one machine (i5-8265U); `write` is about 75% of the time; 6 corpus documents pending
- **Decisions made this session:** ADR 0055 (`requires`), 0056 (version, profiles, public API), 0057 (hit testing), 0058 (layout
  cache in the text service), 0059 (render report: deterministic apart from `timings`, which need `options.clock`), 0060 (bench
  corpus, per-case process, budgets, baseline tolerance 50%, advisory CI job)
- **Notes for next session:** ask before downloading; user approves goldens and pushes; branches with `--no-track`; `PATH="$HOME/.bun/bin:$PATH"`
  (1.4.5); do not chain a commit after lint with `;`; the Read tool cannot open `out/`; `bun run scripts/parse-pdf.ts <file>` checks a form
