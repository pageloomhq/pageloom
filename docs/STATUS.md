# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.
- **Last item worked on:** 2.4 Tables complete (2.4a cell runs and widths, 2.4b static rows and merges, 2.4c rows that divide, 2.4d carried
  totals, 2.4e groups and dynamic columns, 2.4f speed)
- **State:** 2.4 done and on `main` (PRs #63 to #67; CI green; the 2.4b `bench` timing failure was merged on your word). 2.4f found no
  quadratic cost: 500 to 8000 rows scale linearly (about 0.7 ms a row), and the profile is flat (hashing, number formatting, zlib, shaping).
  `golden` passes (51). User checks still unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf`, 1.9 `out/backgrounds.pdf` in three readers
- **Next item:** 2.5 flowing columns (with the `column` breaks 2.2 left), then 2.6 lists and references, 2.7 per-record sections
- **Open problems:**
  - Decide (from 2.3): a `pageNumber` with no scope counts the document, not the section's numbering (`engine/src/resolve/runs.ts:57`);
    a new level 1 heading does not clear level 2 and 3 running titles (`engine/src/render/document.ts:748`); `page.numbering.label` stays
    in digits (`document.ts:762`), no PDF page labels. Also: should `bench` block CI (timing fails on slow runners, hashes always match); a 4th canvas shard (shards take 6 to 11 of 15 minutes)
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency, optional content not copied; `color`, `image` backgrounds
    refused; canvas draws a grey sheet; a file is parsed twice. Structure tree (ADR 0049-0051): links not elements; no `THead`, lists;
    `alt` not bindable; no PDF/A, PDF/UA (PR.12). Pictures (ADR 0047): split `text/paragraph.ts` (over 1,200 lines)
  - Images (ADR 0046): no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at write; tall picture in a padded
    container fails (`plugins/src/image/index.ts`); large PNGs up to 18 s, 1.7 GB
  - Decide: currency code required? (`docs/design/model.md:139`). Canvas repeat limit ~1 GB (`engine/src/render/repeated.ts:6`).
    Containers (ADR 0040, 0041): only a grid divides inside; no nested `stretch`, `groupBy`, `forEach`, `dataSchema`
  - Formats (ADR 0028): `check:format` not in CI. Reviews owed: text C1, C2a, C2b, hyphenation (ADR 0025), fit D2. Text: no CJK justify,
    CFF, variable fonts, italics; huge RTL line crashes (`text/bidi.ts`); RTL cluster across fonts rejected (`text/itemize.ts:100`)
  - Not built: lists, body page numbers, `address` (2.9); `cell` rejected (`engine/src/resolve/runs.ts:79`); pdfme import needs a size limit (ADR 0008); third-party blocks refused at render
    (`engine/src/render/document.ts:403`); `checkRequires` not called at render (3.2). Print-first: `print` may not use `plugins` (PR.2)
- **2.1 to 2.3 notes:** engine page limits are a positive content area and 14,400 pt sides; `firstPageMargins` may not change width
  (`engine/src/resolve/page.ts:139`). Profile 2 (unreleased) holds `splitParagraphs` and `keepHeadingsWithNext`. Empty sections make no
  page, also in profile 1 (ADR 0063): confirm. A last page with no room holds only its header and footer (`last-page`). Linked sections
  take from the previous section in the template, shown or not. Running titles: longest heading measured, taller ones re-break
- **Decisions:** ADR 0055 to 0060 (1.10 to 1.13); 0061 to 0065 (2.2); 0066 page number styles and re-breaking for taller headers;
  0067 last-page variants and `null`; 0068 linked headers and footers; 0069 underlay and overlay `pages`; 0070 running titles;
  0071 to 0075 (2.4): cell runs, static tables, rows that divide, carried totals, groups and columns from data. Not built: shrinking or
  key-column repeat when `columnsFrom` overflows (it errors past `max`); table `sortBy`
- **Notes:** every finished branch gets its own PR to `main`, merged (regular merge) once CI passes; the agent may push (deny removed from
  `.claude/settings.json`). User approves goldens before commit. Golden pages must let the canvas check's self-test fail: no faint text,
  no rows of underscores. Run the canvas check for new cases only (copy with a filter); full run is 12+ min. `PATH="$HOME/.bun/bin:$PATH"`
  (1.4.5); never chain a commit after lint with `;`; Read cannot open `out/`; ask before downloading
