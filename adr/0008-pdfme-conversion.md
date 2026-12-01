# 0008. Converting pdfme templates

- Status: accepted
- Date: 2026-12-01

## Context

`docs/design/model.md` says pdfme templates convert to sections whose body is a canvas per page. pdfme
places typed fields in millimetres on fixed pages; model v2 has no equivalent for some of their settings,
and a template never holds file bytes.

## Decision

`convertPdfme` in `packages/core/src/convert/pdfme` is pure: pdfme JSON in; a template, assets and
warnings out. The format was checked against the pdfme source (commit `edb3663`).

- Each page is a section of that size with zero margins and one canvas of height `page`. Millimetres
  become points. Rotation is copied: degrees clockwise about the centre, which this also fixes for v2.
- Repeated fields (`staticSchema`) become each section's underlay.
- An existing base PDF becomes page backgrounds. The caller stores it and gives its asset ID and page
  sizes; core does not read PDFs.
- Editable fields bind to the field name, made safe for data paths, with their content as sample data.
  Read-only and repeated fields stay fixed.
- Embedded images and SVG are returned as assets; the template and sample data hold only asset IDs. Any
  other value holding a data URL (media type or `;base64`, a comma, content) or an SVG element (with its
  closing tag, or self-closed) is replaced whole by an asset reference or a placeholder, with a warning.
  `https:` URLs are kept. Other forms, such as base64 without a data URL prefix, cannot be told apart
  from text; unknown field types keep only strings up to 1,000 characters.
- Only names, page numbers, `date` and `dateTime` convert from expressions. Others stay as text.
- Text settings become shared named styles, so that they also apply to page numbers.
- Unknown field types become `x-pdfme/<type>` placeholder blocks.
- On blank base PDFs, items below a table, list or expanding text get `pushDown`.
- Everything lost or approximated is a `convert.*` warning with its path in the pdfme template.
- Output is bounded, since a small input can multiply. Repeated fields are converted once and rejected if
  they exceed 5,000,000 characters over all pages; fixed tables and lists share a limit of 50,000 cells and
  items; a table has at most 200 columns and 50,000 rows; line breaks and expressions are limited to
  100,000 over all fields; expressions copy at most 100,000 characters. Past a limit the conversion fails,
  or the table, list or expression is left out with a warning.

## Consequences

- Lost, with a warning: vertical text alignment, automatic font size, inline Markdown, opacity except on
  images, shape corner radius, barcode colours, table borders, padding, cell colours (light header text is
  darkened), header alignment and line height, image cells,
  list spacing, levels of bound lists, date patterns, page padding.
- A table on a canvas does not continue on a new page as pdfme's does. Authors who need that move it into
  a flowing body.
- Fonts are listed as uploads without a file.
- Fidelity is untested until the engine renders canvases.
- Closing a gap changes the model, so it needs a format version bump and a migration.

## Alternatives considered

- **Add vertical alignment and the other settings to the model now:** a larger model for one importer,
  decided before the engine exists.
- **Convert tables into flowing sections:** closer pagination, but every other position would change.
- **Inline images as data URLs:** forbidden by the model.
