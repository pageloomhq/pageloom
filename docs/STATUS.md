# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 2.1 Sections and page setup (2.1a sizes, 2.1b per-page margins, 2.1c section `when`)
- **State:** 2.1 done except `continuous`, `bleed`/`cropMarks`, `color`/`image` backgrounds (still `render.unsupported`). 1.11 to
  1.13 and 2.1 not reviewed. Branch chain, none pushed, no PR: `feat/1.13b-bench` (1.9 to 1.13), then `feat/2.1a-page-sizes`
  (f70dc0c), `2.1b-page-margins` (35c5f0b), `2.1c-section-when` (26eb8c5). `docs/opentempl-learnings` (12bacee) not pushed. User checks
  unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf`, 1.9 `out/backgrounds.pdf` in three readers; `check:canvas` (stopped after 12 min);
  `bench` CI job never run. `golden` passes (36 cases)
- **Next item:** review 1.11 to 2.1, open PRs (1.9 to 1.13, then 2.1); then 2.2 Paginator (also `continuous`, first-page widths)
- **Open problems:**
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency, optional content not copied; `color`, `image` backgrounds
    `render.unsupported` (`engine/src/resolve/page.ts`); canvas draws a grey sheet (`scripts/golden-cases.ts`); a file is parsed twice
  - Structure tree (ADR 0049-0051): links not elements; no `THead`, row headers, lists; `alt` not bindable; no PDF/A, PDF/UA (PR.12).
    Pictures (ADR 0047): no marks, so underline and links stop at one; split `text/paragraph.ts` (over 1,200 lines). Images (ADR 0046):
    no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at write; tall picture in a padded container fails
    (`plugins/src/image/index.ts`, 2.2); large PNGs cost up to 18 s, 1.7 GB. 1.6: raise `plugins/src/shared/symbol.ts` module if scans fail
  - Decide: currency code required? (`docs/design/model.md:139`); one-based item number. Canvas repeat limit ~1 GB
    (`engine/src/render/repeated.ts:6`). Containers (ADR 0040, 0041): only a grid divides inside (2.2); no nested `stretch`, row
    calculation, `groupBy`, `forEach`, `dataSchema`. Links (ADR 0033) unconfirmed in viewers
  - Formats (ADR 0028): `check:format` not in CI. Reviews owed: text C1, C2a, C2b, hyphenation (ADR 0025), fit D2. Text: no CJK justify,
    CFF, variable fonts, italics, Thai dictionaries; huge RTL line crashes (`text/bidi.ts`); RTL cluster across fonts rejected
    (`text/itemize.ts:100`); HarfBuzz freed late (ADR 0018)
  - Not built: paragraph splitting (2.2), lists, `last` headers, body page numbers, keep rules, `address` (2.9); `cell` rejected
    (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`); pdfme import needs a size limit (ADR 0008);
    `.claude/settings.json:10` lets the agent run `golden:approve`. Print-first: `print` may not use `plugins` (PR.2); `plan_status`
    ignores `PR.*`; `check:deps` bars Node in `src/server` (PR.10)
- **1.10 to 1.13 gaps:** `checkRequires` not called at render (3.2); `x-vendor/name` blocks refused at render
  (`engine/src/render/document.ts:344`); only profile `1`, so "side by side" is proved with a stand-in; no `renderPreview`,
  `validatePayload`, `htmlToTemplate`. Hit testing untested for split blocks, lam-alef, `LineBox.map` cost. Layout cache resets when
  a script enters or leaves. Report misses keep rules, scaled images, overflow. Bench: budgets except the invoice's are provisional,
  one machine (i5-8265U), `write` about 75% of time, 6 corpus documents pending
- **2.1 notes (no ADR, no contract change):** engine limits are a positive content area and 14,400 pt sides; the dialog's 51 mm and
  25 mm are Phase 4. Receipt58/80 refused until `continuous`. `firstPageMargins` may not change width (`engine/src/resolve/page.ts`);
  a `top` gutter does not flip when mirrored. Hidden sections are still checked; all hidden is `render.no_sections`
- **Decisions, 1.10 to 1.13:** ADR 0055 (`requires`), 0056 (versions, profiles, public API), 0057 (hit testing), 0058 (layout cache),
  0059 (render report; `timings` need `options.clock`), 0060 (bench corpus, 50% tolerance, advisory CI job)
- **Notes:** ask before downloading; user approves goldens and pushes; branches `--no-track`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5);
  never chain a commit after lint with `;`; Read cannot open `out/`; `scripts/parse-pdf.ts <file>` checks a form
