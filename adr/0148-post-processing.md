# 0148. Post-processing: passwords, prepend and append, watermarks

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.12: merge, overlays and passwords for generated PDFs. The engine already writes
encrypted files (AES-256 with random keys per file, adr/0122) and copies pages of existing PDFs
before and after a document (adr/0103); the worker already draws an overlay on every page for test
keys (adr/0141).

## Decision

- **`pdf` options** on direct generation, raw HTML render and jobs:
  `{ password: { user?, owner, permissions? }, prepend: [assetId], append: [assetId],
  watermark: { text, opacity?, angle?, pages?: 'all' | 'first', color? } }`.
  - `prepend` and `append` name PDF assets of the workspace (adr/0146), at most 20 each; their pages
    are copied as they are (no header, footer, watermark or page number). A name that is not a PDF
    of the workspace is 422 `OUTPUT_INVALID` before anything is charged.
  - **Only the document's own pages are charged**; copied pages are not rendered and cost nothing.
    The page limit still counts them.
  - `password` encrypts the file; it is never stored in the database or logged. For a job it is kept
    with the records in the encrypted job input and deleted with it when the job has run.
  - `watermark` is placed by the worker as an overlay item over every page, or over the first page of
    the first section (`withStamp`, which the test mark now uses too).
- **Jobs:** a zip applies every option to each record's PDF. A merged job takes a watermark only
  (merging encrypted files is not possible, and copied pages per record make little sense there);
  otherwise 422 `OUTPUT_INVALID`.
- Merging several finished PDFs on their own is the merged job output (adr/0136) and the print
  package's `merge`; no separate endpoint now.

## Consequences

- A stamp image, stamps with fields (page numbers, dates) and signatures through the API are later.
