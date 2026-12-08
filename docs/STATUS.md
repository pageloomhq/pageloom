# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.
- **Last item worked on:** 2.3 Headers and footers variants (2.3a number styles, 2.3b last page, 2.3c linked, 2.3d page layers, 2.3e running titles)
- **State:** 2.3 done and on `main` (PR #59 for 2.3a–d, #61 for 2.3e; CI green). Everything from 1.9 to 2.3 is merged (#56, #58, #59, #60
  OpenTempl docs, #61); no open PRs. 2.2 leaves 2.2d-ii (first-page margins of another width) and `column` breaks (2.5). `golden` passes
  (46). User checks still unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf`, 1.9 `out/backgrounds.pdf` in three readers
- **Next item:** 2.4 Tables complete (carry-forward, continuation rows, row split, groups, spans, nested, empty, dynamic columns): plan it
  in parts first, as 2.3 was. Then 2.5 flowing columns, 2.6 lists and references, 2.7 per-record sections
- **Open problems:**
  - Decide (from 2.3): a `pageNumber` with no scope counts the document, not the section's numbering (`engine/src/resolve/runs.ts:57`);
    a new level 1 heading does not clear level 2 and 3 running titles (`engine/src/render/document.ts:748`); `page.numbering.label` stays
    in digits (`document.ts:762`), no PDF page labels. Also: should `bench` block CI (it failed once on a slow runner, 114.8 ms > 100)
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency, optional content not copied; `color`, `image` backgrounds
    refused; canvas draws a grey sheet; a file is parsed twice. Structure tree (ADR 0049-0051): links not elements; no `THead`, lists;
    `alt` not bindable; no PDF/A, PDF/UA (PR.12). Pictures (ADR 0047): split `text/paragraph.ts` (over 1,200 lines)
  - Images (ADR 0046): no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at write; tall picture in a padded
    container fails (`plugins/src/image/index.ts`); large PNGs up to 18 s, 1.7 GB
  - Decide: currency code required? (`docs/design/model.md:139`). Canvas repeat limit ~1 GB (`engine/src/render/repeated.ts:6`).
    Containers (ADR 0040, 0041): only a grid divides inside; no nested `stretch`, `groupBy`, `forEach`, `dataSchema`
  - Formats (ADR 0028): `check:format` not in CI. Reviews owed: text C1, C2a, C2b, hyphenation (ADR 0025), fit D2. Text: no CJK justify,
    CFF, variable fonts, italics; huge RTL line crashes (`text/bidi.ts`); RTL cluster across fonts rejected (`text/itemize.ts:100`)
  - Not built: lists, body page numbers, `address` (2.9); `cell` rejected (`engine/src/resolve/runs.ts:79`); long tables quadratic
    (`plugins/src/table/data.ts:13`); pdfme import needs a size limit (ADR 0008); third-party blocks refused at render
    (`engine/src/render/document.ts:403`); `checkRequires` not called at render (3.2). Print-first: `print` may not use `plugins` (PR.2)
- **2.1 to 2.3 notes:** engine page limits are a positive content area and 14,400 pt sides; `firstPageMargins` may not change width
  (`engine/src/resolve/page.ts:139`). Profile 2 (unreleased) holds `splitParagraphs` and `keepHeadingsWithNext`. Empty sections make no
  page, also in profile 1 (ADR 0063): confirm. A last page with no room holds only its header and footer (`last-page`). Linked sections
  take from the previous section in the template, shown or not. Running titles: longest heading measured, taller ones re-break
- **Decisions:** ADR 0055 to 0060 (1.10 to 1.13); 0061 to 0065 (2.2); 0066 page number styles and re-breaking for taller headers;
  0067 last-page variants and `null`; 0068 linked headers and footers; 0069 underlay and overlay `pages`; 0070 running titles
- **Notes:** every finished branch gets its own PR to `main`, merged (regular merge) once CI passes; the agent may push (deny removed from
  `.claude/settings.json`). User approves goldens before commit. Golden pages must let the canvas check's self-test fail: no faint text,
  no rows of underscores. Run the canvas check for new cases only (copy with a filter); full run is 12+ min. `PATH="$HOME/.bun/bin:$PATH"`
  (1.4.5); never chain a commit after lint with `;`; Read cannot open `out/`; ask before downloading
