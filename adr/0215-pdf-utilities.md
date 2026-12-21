# 0215. PDF utilities

- Status: accepted
- Date: 2026-12-21

## Context

Phase 7 asks for PDF utilities: merge, split, reorder and rotate pages of files people already have.
The engine can already copy pages of other PDFs (prepend and append, adr/0103 and adr/0104), and
the bulk job merges its own PDFs with `mergePdfFiles`. What was missing is picking single pages,
turning them, and an API call for files that did not come from a template.

## Decision

- Engine: `editPdfFiles(sink, files, { pages?, encryption?, metadata?, now?, subsetter })`. Each
  chosen page is a display list with one `pdfPage` op, turned by a `transform` for 90, 180 and 270
  degrees (a sideways page swaps its size). Nothing is laid out again; text stays selectable. The
  copied-page limits apply (100 files, 2,000 pages, 100 MB together). Errors are engine errors
  (`pdf.no_page`, `pdf.too_large`, the parse codes).
- API: `POST /v1/workspaces/:w/pdf/edit` with `files` (PDF asset IDs, up to 20), optional `pages`
  (`file`, `page`, `rotate`), `password` (the generation shape), `title` and `fileName`. Split is the
  same call with fewer pages; no zip of parts.
- The file is made whole in memory before credits are held, so a file that cannot be made is never
  billed, and nothing needs a refund. One credit per page of the new file, once per
  Idempotency-Key, like generation.
- A test key is free, but copied pages cannot carry the TEST mark (it would need text laid over
  foreign pages), so a test key makes files of up to 3 pages only.

## Consequences

- No watermark, page numbers, redaction or compression on edited files yet: each needs drawing over
  copied pages and gets its own item (redaction is listed for Phase 7).
- Big files are held in memory once per request; the 100 MB limit bounds it.
