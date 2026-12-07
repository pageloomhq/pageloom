# 0054. PDF pages as backgrounds

- Status: accepted
- Date: 2026-12-06

## Context

Item 1.9b puts a page of an uploaded PDF (a government form, a letterhead) under a section's content. ADR 0053
reads such files; this decides how a page reaches the display list, the writer and the canvas.

## Decision

- **Template:** `section.page.background = { pdf: { assetId, page }, perPage?: 'all' | 'first' | 'rest' }`.
  `first` is the first page of the section, as for the `first` header; `rest` the others. `color` and `image`
  are still `render.unsupported`, each at its own path.
- **Placement:** the source page is drawn at its own size, 1:1, from the page's top-left corner, so coordinates
  measured on a form stay right. A size that differs from the section's is not an error and not corrected: it
  shows as a blank strip or is cut off.
- **Display list, format 3:** the command `{ op: 'pdfPage', id, x, y, width, height }`, and `resources.pdfPages`
  (left out when empty, so lists without one are as before). `id` is `assetId#page`. The engine wraps it in an
  `Artifact` tag, first on the page, before underlays.
- **Writer:** `pdfPages: { id, data, page }[]` is read and every page copied when the writer is made, so a file that
  cannot be used fails before any byte, whichever pages show it. Objects get their numbers, and are written, when
  a page first shows the form. A file is read once for all its pages (the engine passes the same bytes for each).
  A page is one Form XObject: `BBox` the crop box,
  `Matrix` for the crop origin, `Rotate` and `UserUnit`, content streams decoded, joined and compressed again.
  The objects it reaches are copied with new numbers, shared by the other pages of the same file. Streams are
  copied as stored, with their filters. Dropped: `Parent`, `StructParent(s)`, `Metadata`, `PieceInfo`,
  `LastModified`, `AF`, and what only they led to is not copied; a stream with its data in another file is
  refused. The copy is held compressed until it is written. The text of copied values is charged each time a
  value is used, 32 MB in all for a document, so that a small file cannot make a large one by naming a long
  string many times; past that the page is `pdf.too_large`. An object that a page reads as its content stream is
  nothing among its resources, even if another page copies it. Objects that are neither dictionaries
  nor streams are written where they are used, and a loop among them is refused.
- **Not copied:** annotations, form fields, the page's transparency `Group` and the document's optional-content
  settings. A background is how the page looks.
- **Engine:** the provider's `pdfPage` returns the whole file; the engine reads it with `parsePdf` and takes the
  size from the file. At most 100 distinct pages and 100 MB of files (each file counted once) on top of the
  parser's limits; each file is asked for, counted and read once. Errors, all in the `resources` stage and at `sections[n].page.background.pdf`:
  `pdf.not_found`, `pdf.corrupt`, `pdf.unsupported` (encrypted, or a filter not read), `pdf.too_large`,
  `pdf.no_page`. A failure while copying becomes `BackgroundError`, and the same codes.
- **Canvas:** draws a grey sheet where the page is. The canvas check leaves the `backgrounds` case out.

## Consequences

- A background with values drawn as form-field appearances only (no page content) does not show them.
- Fonts and images of the source are embedded again and cost bytes; a file used under two IDs is not shared.
- Each file is read twice, once by the engine to check it and once by the writer to copy it; and the writer's
  loops over pages are quadratic in the pages shown (at most 100). Both are cheap at these sizes.
- A page used on 50 pages of the output is written once.
- The canvas is not equal to the PDF here. A real renderer waits for a use in the editor.
- Format 3 changes the number of `link` and the later commands, so format 2 files are not read.
