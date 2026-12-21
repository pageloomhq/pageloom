# 0217. Word export

- Status: accepted
- Date: 2026-12-21

## Context

Phase 7 lists Word export: people want a document they can keep editing, such as a contract or a
letter made from a template and then changed by hand. A PDF cannot be edited, and a Word file that
places every line where the PDF does (text boxes) cannot be edited well either. The engine is the
only place that knows what a template shows for some data: `repeat`, `if`, components, lists,
captions, footnotes, translations and redaction are all resolved there.

## Decision

- Engine: `RenderOptions.keepResolved` adds `resolved` to the laid-out document: each section's
  page size and margins, its body blocks with runs filled, and its headers and footers filled but for
  page numbers, page counts and running titles (`RunValues.keepPageRuns`), plus `valuesOf(blockId)`
  for blocks whose content the plugin reads from data (bound tables, key-value lists). This is an
  addition to the engine's public API, not a second layout.
- New portable package `@pageloom/docx` (core, engine, plugins, fflate): `templateToDocx` lays the
  document out once (for picture sizes and the page count, which bills the file) and writes the
  resolved blocks as WordprocessingML: paragraphs and headings with Word heading styles, the
  template's named styles as Word styles, marks, links, bookmarks, tables (static with merges, and
  bound through the table plugin's own `bodyRows`, `withColumns` and footers), rows and grids as
  borderless tables, key-value lists, code, pictures (PNG and JPEG), page breaks, rules, a TOC field,
  sections with page size and margins, and headers and footers with PAGE, NUMPAGES and STYLEREF
  fields. Redacted text is a black bar with none of its text (adr/0216). Zip entries have a fixed
  time: the same inputs give the same bytes.
- What Word cannot show as the PDF does (formulas as LaTeX, form fields as lines, canvas blocks in
  order) or leaves out (codes, charts, shapes, inline pictures, `last` headers) is a
  `render.word_export` warning, returned in `x-pageloom-warnings`.
- API: `POST /v1/workspaces/:w/templates/:t/docx` with the generate body without `pdf`. One credit
  per page of the PDF the same data makes, charged once the file is made, once per Idempotency-Key.
  A Word file carries no test mark, so a test key makes files of up to 3 pages (as adr/0215).
- Studio: the fill page has a Word file button next to Create PDF.

## Consequences

- Word lays the text out itself, so line and page breaks differ from the PDF; the page count billed
  is the PDF's.
- Codes, charts and shapes need a rasteriser or DrawingML to appear; each is its own later item.
