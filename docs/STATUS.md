# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.
- **Last item worked on:** 2.5 flowing columns (PR #69), 2.6a lists (#70), 2.6b captions (#71); 2.4 tables finished before (#63 to #68)
- **State:** all on `main`, CI green (`bench` timing flaked on #70 and #71, passed on rerun; hashes always match). `golden` passes (54).
  2.6 is in slices: a lists, b captions done; c references (`ref` runs, page numbers in body text: needs a second pass), d bookmarks (PDF
  outline), e contents (`toc`). User checks unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf`, 1.9 `out/backgrounds.pdf` in three readers;
  goldens `columns-resume`, `lists`, `captions` were approved before the user had seen the images
- **Next item:** 2.6c references: plan with the running-titles approach (ADR 0070: measure the widest page number, re-break if taller)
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
  - Not built: body page numbers (2.6c), `address` (2.9); `cell` rejected (`engine/src/resolve/runs.ts:79`); pdfme import needs a size limit (ADR 0008); third-party blocks refused at render
    (`engine/src/render/document.ts:403`); `checkRequires` not called at render (3.2). Print-first: `print` may not use `plugins` (PR.2)
- **2.1 to 2.3 notes:** engine page limits are a positive content area and 14,400 pt sides; `firstPageMargins` may not change width
  (`engine/src/resolve/page.ts:139`). Profile 2 (unreleased) holds `splitParagraphs` and `keepHeadingsWithNext`. Empty sections make no
  page, also in profile 1 (ADR 0063): confirm. A last page with no room holds only its header and footer (`last-page`). Linked sections
  take from the previous section in the template, shown or not. Running titles: longest heading measured, taller ones re-break
- **Decisions:** ADR 0055 to 0060 (1.10 to 1.13); 0061 to 0065 (2.2); 0066 page number styles and re-breaking for taller headers;
  0067 last-page variants and `null`; 0068 linked headers and footers; 0069 underlay and overlay `pages`; 0070 running titles;
  0071 to 0075 (2.4): cell runs, static tables, rows that divide, carried totals, groups and columns from data. Not built: shrinking or
  key-column repeat when `columnsFrom` overflows (it errors past `max`); table `sortBy`;
  0076 flowing columns (equal widths divide, others move whole; more column breaks than columns is an error; no tables inside divide);
  0077 lists (paragraph `list` numbered in a pass; bundled fonts lack ◦ ▪ ☐; no right-to-left items); 0078 captions (English labels,
  `<id>.caption` paragraphs)
- **Notes:** every finished branch gets its own PR to `main`, merged (regular merge) once CI passes; the agent may push (deny removed from
  `.claude/settings.json`). User approves goldens before commit. Golden pages must let the canvas check's self-test fail: no faint text,
  no rows of underscores. Run the canvas check for new cases only (copy with a filter); full run is 12+ min. `PATH="$HOME/.bun/bin:$PATH"`
  (1.4.5); never chain a commit after lint with `;`; Read cannot open `out/`; ask before downloading
