# 0104. Merging printed PDFs

- Status: accepted
- Date: 2026-12-16

## Context

PR.7d: the spec lists `mergePdfs()` for several printed documents. ADR 0103 already copies whole pages of
other PDFs, through the writer's background copy (ADR 0054), before and after a printed document.

## Decision

- **Engine:** `mergePdfFiles(sink, files, { subsetter, metadata?, now? })` writes the pages of the files in
  order and nothing else, with the same reading, IDs, limits (100 files, 2,000 pages, 100 MB) and error
  codes as `copied.before` (paths `copied.before[i]`). No files is `pdf.no_page`. Every file is read and every
  page copied before the first byte. The new file is untagged: all its pages are artifacts, so a structure tree
  would be empty.
- **Print:** `Printer.merge(files, { metadata?, output: { createdAt? } })` returns `{ pdf, pages, hash }`.
  Metadata and the date are checked by `resolveOptions`, as for a print. Bad input is
  `print.invalid_options` at `files` or `files[i]`, the message naming the PDF code. The server entry
  exports `mergePdfs(files, options)` over the default printer. No CLI command yet.

## Consequences

- As with prepend and append: links, bookmarks, form fields, tags and page labels of the files are lost.
- Merging is a copy, not a re-render: two files that embed the same font carry it twice.
