# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.
- **Last item worked on:** 2.2 Paginator (2.2a paragraph splitting, 2.2b keep with next, 2.2c breaks, 2.2d anchors and rolls, 2.2e report)
- **State:** 2.2 done except 2.2d-ii (first-page margins of another width: needs layout at two widths) and `column` breaks (2.5). 1.11 to
  1.13, 2.1 and 2.2 not reviewed. Branches, none pushed, no PR, in one chain: `feat/1.13b-bench` (1.9 to 1.13), 2.1a/b/c, 2.2a to 2.2d,
  `feat/2.2e-report-adjustments` (2383e1c); `docs/opentempl-learnings` (12bacee) apart. User checks unconfirmed: 1.6 phone scan; 1.8
  `out/w5.pdf`, 1.9 `out/backgrounds.pdf` in three readers; `check:canvas` (stopped after 12 min; not run for any 2.1/2.2 golden);
  `bench` CI job never run. `golden` passes (41); `check:bench` failed on time only while the machine was slow (hashes equal): rerun
- **Next item:** review 1.11 to 2.2, open PRs (1.9 to 1.13, 2.1, 2.2); then 2.3 Headers and footers variants (or 2.2d-ii)
- **Open problems:**
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency, optional content not copied; `color`, `image` backgrounds
    `render.unsupported` (`engine/src/resolve/page.ts`); canvas draws a grey sheet (`scripts/golden-cases.ts`); a file is parsed twice
  - Structure tree (ADR 0049-0051): links not elements; no `THead`, row headers, lists; `alt` not bindable; no PDF/A, PDF/UA (PR.12).
    Pictures (ADR 0047): no marks, so underline and links stop at one; split `text/paragraph.ts` (over 1,200 lines). Images (ADR 0046):
    no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at write; tall picture in a padded container fails
    (`plugins/src/image/index.ts`); large PNGs up to 18 s, 1.7 GB. 1.6: raise `shared/symbol.ts` module if scans fail
  - Decide: currency code required? (`docs/design/model.md:139`); one-based item number. Canvas repeat limit ~1 GB
    (`engine/src/render/repeated.ts:6`). Containers (ADR 0040, 0041): only a grid divides inside; no nested `stretch`, row
    calculation, `groupBy`, `forEach`, `dataSchema`. Links (ADR 0033) unconfirmed in viewers
  - Formats (ADR 0028): `check:format` not in CI. Reviews owed: text C1, C2a, C2b, hyphenation (ADR 0025), fit D2. Text: no CJK justify,
    CFF, variable fonts, italics, Thai dictionaries; huge RTL line crashes (`text/bidi.ts`); RTL cluster across fonts rejected
    (`text/itemize.ts:100`); HarfBuzz freed late (ADR 0018)
  - Not built: lists, `last` headers (2.3), body page numbers, `address` (2.9); `cell` rejected
    (`engine/src/resolve/runs.ts:74`); long tables quadratic (`plugins/src/table/data.ts:13`); pdfme import needs a size limit (ADR 0008);
    `.claude/settings.json:10` lets the agent run `golden:approve`. Print-first: `print` may not use `plugins` (PR.2); `plan_status`
    ignores `PR.*`; `check:deps` bars Node in `src/server` (PR.10)
- **1.10 to 1.13 gaps:** `checkRequires` not called at render (3.2); `x-vendor/name` blocks refused at render
  (`engine/src/render/document.ts:344`); no `renderPreview`, `validatePayload`, `htmlToTemplate`. Hit testing: lam-alef and `LineBox.map`
  cost untested. Layout cache resets when a script enters or leaves. Bench: budgets except the invoice's are provisional, one machine
  (i5-8265U), `write` about 75% of time, 6 corpus documents pending
- **2.1 and 2.2 notes:** engine limits are a positive content area and 14,400 pt sides (the dialog's 51 mm and 25 mm are Phase 4);
  `firstPageMargins` may not change width (`engine/src/resolve/page.ts`); `bleed`, `cropMarks`, `color`/`image` backgrounds refused. Profile 2
  (unreleased) holds `splitParagraphs` and `keepHeadingsWithNext`; `link-blocks` and `hyphenation` goldens are pinned to profile 1. Split
  paragraphs are two structure elements; keep-with-next only for top-level boxes; `pageBreak` is not placed, so not linkable. Empty sections
  no longer make a blank page, also in profile 1 (ADR 0063): confirm. Report: text overflow only, no scaled images (none exist)
- **Decisions:** ADR 0055 to 0060 (1.10 to 1.13); 0061 (paragraph splitting, profile 2), 0062 (keep with next), 0063 (breaks, blank
  pages, requests, empty sections), 0064 (anchors, rolls), 0065 (report adjustments)
- **Notes:** ask before downloading; user approves goldens and pushes; branches `--no-track`; `PATH="$HOME/.bun/bin:$PATH"` (1.4.5);
  never chain a commit after lint with `;`; Read cannot open `out/`; `scripts/parse-pdf.ts <file>` checks a form
