# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.
- **Last item worked on:** PR.11c MathML Core via the math tree (ADR 0119; golden `print-mathml` awaiting approval). PR.11b LaTeX in HTML (`data-latex`, delimiters, ADR 0118; golden `print-math`). PR.11a formula block and formula runs (ADR 0117; golden `formulas`; math font = first `Zmth` fallback with a MATH table). 2.11 M2 chemistry: `\ce{}` tokenizer `core/src/math/chem.ts`, layout `engine/src/math/chem-layout.ts` (ADR 0116; golden `chem-reactions`). 2.11 M1 math layout (own MATH reader, ADR 0115; golden `math-constructs`). M0 tree and LaTeX (#112, ADR 0114). PR.10 done (#107-#111, ADR 0109-0113): 0.2 complete, not published. PR.10c print server and Docker (#109, ADR 0111). PR.10b worker pool (#108, ADR 0110). PR.10a compatibility (#107, ADR 0109). PR.9 decoders (#106, ADR 0108). PR.8b codes (#105, ADR 0107). PR.8a data templates (#104, ADR 0106). PR.7e watermark pictures (#103, ADR 0105). PR.7d `mergePdfs()` (#102, ADR 0104). PR.7c (#101, ADR 0103). PR.7b watermark (#100, ADR 0102). PR.7a bookmarks, TOC (#99); PR.6d types (#98); PR.6c (#97); PR.4 (#90,
  ADR 0093); PR.3 headers and footers (#89, ADR 0092); PR.2 `createPrinter` (#88, ADR 0091); PR.1 (#87).
- **State:** PR.1–PR.6 done. 0.1 beta builds with types; user chose not to publish yet (ask before any npm publish). CLI never fetches; no `--watch`. `maxPages` checked before any byte. Missing images left out, no placeholder box. Noto set lacks CJK, emoji, italics. `@page :blank` and named pages still reported (ADR 0095). `golden` 67 (`print-minutes`, `print-variants`). Fixed heights do not clip. No Letter-locale default; `timeoutMs` not enforced; `maxPages` after layout. CI: `bench` warns on time, fails on hash or memory (ADR 0060); four canvas
  shards. Unconfirmed: 1.6 phone scan; 1.8 `out/w5.pdf`, 1.9 `out/backgrounds.pdf`; goldens `columns-resume`, `lists`, `captions`
- **Next item:** PR.11d speech/tags, `math.font`, 0.3. Gaps: display formula does not keep with the paragraph before; `numbered` refused. M3 formula plugin is Phase 3 (3.11). Noto Sans Math has no horizontal ⇌ ↔ (ADR 0116). Default math font is Noto Sans Math (STIX Two Math not in assets). Ask before publishing 0.2 (npm, Docker, playground). Server: no `/v1/merge`, no per-job timeout; image not published (ask first). `images.maxDpi`: asked user (defer to I3 recommended). Left: `amountInWords` (engine format not built). Left in PR.7: TOC entries are not links; no `mergePdfs` CLI. Gap: worker bundle; TOC entries are not links. N4 gaps: opacity fades each part, not as a group (ADR 0090); one radius only;
  no radial gradients from CSS. Gaps: `tfoot` once only, absolute in a positioned box, italics, monospace, `lang` (`engine/src/resolve/fonts.ts:245`)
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
    (`engine/src/render/document.ts:403`); `checkRequires` not called at render (3.2). Print: plain `printHtml` waits for PR.6 bundling (ADR 0091)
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
  `<id>.caption` paragraphs); 0079 references (page numbers need a fixpoint pass, up to `MOST_PASSES + 1`); 0080 bookmarks and outline (headings and `bookmark` blocks; at most 10,000 items; no golden); 0081 contents (engine pass, plain digits); 0082 HTML maps to v2 blocks, no interim engine; 0083 HTML cascade; 0084 content-sized flex and tables; 0085 HTML images; 0086 inline-block and positioning; 0087 HTML break rules; 0088 running headers; 0089 gradients and highlights; 0090 rounded corners and opacity; 0091 printer and plugins; 0092 print headers and footers; 0093 variants; 0094 font families; 0095 left and right pages; 0096 print images; 0097 Noto add-on; 0098 print CLI and server entry; 0099 streaming; 0100 print bundle; 0101 bookmarks and TOC; 0102 turned items, watermark; 0103 copied pages before and after; 0104 merging PDFs; 0105 watermark pictures; 0106 data templates; 0107 codes from HTML; 0108 image decoders; 0109 compatibility; 0110 worker pool; 0111 print server; 0112 preview; 0113 playground; 0114 canonical LaTeX; 0115 math layout; 0116 chemistry; 0117 formulas in documents; 0118 LaTeX in HTML; 0119 MathML Core
- **Notes:** every finished branch gets its own PR to `main`, squash-merged (main allows only squash since PR 100) once CI passes; the agent may push (deny removed from
  `.claude/settings.json`). After each `/handoff`, run `/next-step` and start the item without waiting (user rule). User approves goldens before commit. Golden pages must let the canvas check's self-test fail: no faint text,
  no rows of underscores. Run the canvas check for new cases only (copy with a filter); full run is 12+ min. `PATH="$HOME/.bun/bin:$PATH"`
  (1.4.5); never chain a commit after lint with `;`; Read cannot open `out/`; ask before downloading
