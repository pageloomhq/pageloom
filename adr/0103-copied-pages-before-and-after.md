# 0103. Pages of other PDFs before and after the document

- Status: accepted
- Date: 2026-12-16

## Context

PR.7c: print's `prepend` and `append` (existing PDFs, "their pages copied without re-rendering") were left
out with `print.not_supported`. The writer already copies a page of another file as a Form XObject for
section backgrounds (ADR 0054), and print may not compute layout.

## Decision

- **Engine:** `PdfOptions.copied = { before?: Uint8Array[]; after?: Uint8Array[] }`. `writeDocument` reads
  the files with `parsePdf` after layout and makes one display list per page: the page at its own size, one
  `pdfPage` command at 0,0 inside an `Artifact` tag. They are written before and after the document's own
  pages, through the same writer, so the file is still written in one pass and copied objects are shared as
  for backgrounds. Nothing else touches them: no header, footer, watermark, page number or bookmark, and
  page numbers and `totalPages` count only the document's own pages.
- **IDs:** `copied:<before|after>:<index>#<page>`, with `:` added in front until no background ID starts
  the same way, since an asset ID may be any text.
- **Limits:** 100 files, 2,000 pages and 100 MB together (`MOST_COPIED`), on top of the parser's limits
  and the writer's 32 MB of copied text per document. Errors are the background codes (`pdf.corrupt`,
  `pdf.unsupported`, `pdf.too_large`) at `copied.before[i]` or `copied.after[i]`, stage `resources`, all
  before the first byte.
- **`beforeWrite`** gets the number of copied pages as a second argument, and `writeDocument` returns a
  `WrittenDocument` with `copied: { before, after }`, so hosts can count all pages.
- **Print:** `prepend`/`append` map to `copied`; `pages` and `maxPages` count the copied pages; a file that
  cannot be copied is `print.invalid_options` at `prepend[i]`/`append[i]`, the message naming the PDF code.
  The CLI gains `--prepend` and `--append` (repeatable).

## Consequences

- As for backgrounds, annotations, links, form fields, bookmarks, the structure tree and page labels of the
  copied files are lost; the pages are artifacts in a tagged file, so a reader skips them.
- Every copied page is held, compressed, until written; 2,000 pages of a large file cost memory.
- `layoutDocument` and the canvas do not see copied pages: they exist only when writing.
- `mergePdfs()` of several printed documents is still to do (it can reuse this).
