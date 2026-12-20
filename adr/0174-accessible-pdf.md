# 0174. Accessible PDF (PDF/UA-1)

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.6 asks for PDF/UA, MathML and spoken formulas (M6). MathML export, the hidden MathML
mirror in the formula editor and spoken alt text for formulas (`speakMath`, `Formula` tags) were
built in 2.11, 4.9 and PR.11. Files were already tagged (adr/0049), with `/Lang`, `DisplayDocTitle`,
`Note` IDs and table header scopes. veraPDF's PDF/UA-1 profile on the conformance corpus found what
was missing: no PDF/UA identification, links outside the structure tree and without a description,
table cells that span columns without saying so, and glyphs that map to no text (pieces of tall
brackets, later glyphs of a cluster).

## Decision

- **Writer option `pdfUA: '1'`.** Writes `pdfuaid:part 1` in the XMP; with PDF/A as well, the
  schema is described with a PDF/A extension schema. Refused before any byte without tags, a title
  or a language (`PdfError`).
- **Links are tagged.** A link inside an element becomes a `Link` element holding an `OBJR` to its
  annotation; the annotation has `/StructParent` and `/Contents` (its address, or the destination's
  block ID for a link inside the document). Pages and tagged links share one count of parent-tree
  keys, in the order they are written, so the tree is still written once at the end. A link in an
  artifact stays untagged. The link's text stays in the paragraph's content, not in the `Link`
  element: the layout keeps no link text yet.
- **Cells that span say so.** `beginTag` takes `colSpan` and `rowSpan` (1 to 1000, table cells only),
  written as `/A << /O /Table /ColSpan n /RowSpan n >>`. Display list format 6.
- **Every glyph maps to text.** A later glyph of a cluster maps to the cluster's text after its first
  character (a combining mark) or to its one character (a piece of a bracket), invisible characters
  left out. The cluster's span still carries the real text as `ActualText`, so copied text is
  unchanged; the map only fills what had no entry.
- **Engine.** `PdfOptions.pdfUA`. The language is the host's, else the report's (adr/0173). A missing
  title or language is `render.accessible_pdf` before `beforeWrite`, so hosts refuse it before any
  byte and before any charge.
- **Print.** `output.pdfUA: '1'` needs `metadata.title` and `metadata.language` (checked with the
  options) and tagged output. Combines with PDF/A.
- **API.** `pdf.pdfA` (`2b`/`3b`), `pdf.pdfUA` (`1`) and `pdf.title` on generate (and jobs, through the
  same post-processing). For PDF/UA the title defaults to `fileName`; the language comes from the
  request, the data's `languageFrom` field or the template. Missing ones are a 422, never billed. PDF/A
  with a password or prepend/append is a 422 `OUTPUT_INVALID`.
- **Checked.** `bun run conformance` checks each corpus document as PDF/A-2b and PDF/UA-1 together
  with veraPDF: 17 of 17 pass both.

## Consequences

- Readers announce a link by its address, not its text, until the layout keeps link text.
- veraPDF checks the machine rules only; reading order, alt text quality and the Matterhorn human
  checks still need a person.
- Studio export has no PDF/UA switch yet; the API, the SDK body and `@pageloom/print` do.
