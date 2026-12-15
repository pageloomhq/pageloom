# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.
- **Last item worked on:** 2.6e contents (`toc`, #77, ADR 0081); before it 2.6a to 2.6d (#69 to #74). 2.6 is done.
- **State:** all on `main`, CI green (repo made public on 2026-12-15 after private Actions minutes ran out). `golden` passes (56). CI: `bench`
  warns on time, fails only on hash or memory (ADR 0060); four canvas shards (~7 min each). Unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf`,
  1.9 `out/backgrounds.pdf` in three readers; goldens `columns-resume`, `lists`, `captions` approved unseen (`contents` shown to user)
- **Next item:** back on the print-first track (`docs/design/print-first-track.md` step 4): HTML renderer N0 spike
  (`docs/specs/html-to-pdf-plan.md`). Taffy already runs (ADR 0010); N0 adds parse5 8.1.1 and css-tree 3.2.1 to `packages/html`,
  renders one corpus invoice end to end, compares litehtml and Blitz, decides on an interim engine, ADR 0082. 2.7 onward waits.
- **Open problems:**
  - Decide (from 2.3): a `pageNumber` with no scope counts the document, not the section's numbering (`engine/src/resolve/runs.ts:57`);
    a new level 1 heading does not clear level 2 and 3 running titles (`engine/src/render/document.ts:748`); `page.numbering.label` stays
    in digits (`document.ts:762`), no PDF page labels. Page numbers in references and headers are plain digits, not the section's roman or letter style (ADR 0079): decide
  - Backgrounds (ADR 0053, 0054): annotations, form fields, transparency, optional content not copied; `color`, `image` backgrounds
    refused; canvas draws a grey sheet; a file is parsed twice. Structure tree (ADR 0049-0051): links not elements; no `THead`, lists;
    `alt` not bindable; no PDF/A, PDF/UA (PR.12). Pictures (ADR 0047): split `text/paragraph.ts` (over 1,200 lines)
  - Images (ADR 0046): no SVG, web or base64 (I2), `maxDpi`/`adjust` (I3); damaged PNG found only at write; tall picture in a padded
    container fails (`plugins/src/image/index.ts`); large PNGs up to 18 s, 1.7 GB
  - Decide: currency code required? (`docs/design/model.md:139`). Canvas repeat limit ~1 GB (`engine/src/render/repeated.ts:6`).
    Containers (ADR 0040, 0041): only a grid divides inside; no nested `stretch`, `groupBy`, `forEach`, `dataSchema`
  - Formats (ADR 0028): `check:format` not in CI. Reviews owed: text C1, C2a, C2b, hyphenation (ADR 0025), fit D2. Text: no CJK justify,
    CFF, variable fonts, italics; huge RTL line crashes (`text/bidi.ts`); RTL cluster across fonts rejected (`text/itemize.ts:100`)
  - Not built: `address` (2.9); `cell` rejected (`engine/src/resolve/runs.ts:79`); pdfme import needs a size limit (ADR 0008); third-party blocks refused at render
    (`engine/src/render/document.ts:403`); `checkRequires` not called at render (3.2). Print-first: `print` may not use `plugins` (PR.2)
- **2.1 to 2.3:** engine page limits are a positive content area and 14,400 pt sides; `firstPageMargins` may not change width
  (`engine/src/resolve/page.ts:139`). Profile 2 (unreleased) holds `splitParagraphs` and `keepHeadingsWithNext`. Empty sections make no
  page, also in profile 1 (ADR 0063): confirm. A last page with no room holds only its header and footer (`last-page`). Linked sections
  take from the previous section in the template, shown or not. Running titles: longest heading measured, taller ones re-break
- **Decisions:** ADR 0055 to 0060 (1.10 to 1.13); 0061 to 0065 (2.2); 0066 page number styles and re-breaking for taller headers;
  0067 last-page variants and `null`; 0068 linked headers and footers; 0069 underlay and overlay `pages`; 0070 running titles;
  0071 to 0075 (2.4): cell runs, static tables, rows that divide, carried totals, groups and columns from data. Not built: shrinking or
  key-column repeat when `columnsFrom` overflows (it errors past `max`); table `sortBy`;
  0076 flowing columns (equal widths divide, others move whole; more column breaks than columns is an error; no tables inside divide);
  0077 lists (paragraph `list` numbered in a pass; bundled fonts lack ◦ ▪ ☐; no right-to-left items); 0078 captions (English labels,
  `<id>.caption` paragraphs); 0079 references (page numbers need a fixpoint pass, up to `MOST_PASSES + 1`); 0080 bookmarks and outline (headings and `bookmark` blocks; at most 10,000 items; no golden); 0081 contents (engine pass, plain digits)
- **Notes:** every finished branch gets its own PR to `main`, merged (regular merge) once CI passes; the agent may push (deny removed from
  `.claude/settings.json`). After each `/handoff`, run `/next-step` and start the item without waiting (user rule). User approves goldens before commit. Golden pages must let the canvas check's self-test fail: no faint text,
  no rows of underscores. Run the canvas check for new cases only (copy with a filter); full run is 12+ min. `PATH="$HOME/.bun/bin:$PATH"`
  (1.4.5); never chain a commit after lint with `;`; Read cannot open `out/`; ask before downloading
