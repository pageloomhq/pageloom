# 0053. PDF parser and its limits

- Status: accepted
- Date: 2026-12-06

## Context

Item 1.9 puts pages of uploaded PDFs under a template's content (government forms, letterheads). The writer must
copy a page and what it needs, so the parser has to read the structure of files we did not write, which may be
hostile. 1.9a is the parser; 1.9b is the background pages.

## Decision

- `parsePdf(bytes, limits?)` in `@pageloom/pdf` (portable, no new dependency) returns a `PdfDocument`: page count,
  each page's size (crop box inside the media box, times `UserUnit`, turned by `Rotate`, with the inherited boxes,
  resources and rotation), and `pageGraph`, the resources and content of a page with every object they reach,
  never the page tree above it. It reads values and streams; it draws and edits nothing.
- Read: classic tables, cross-reference streams, object streams, hybrid files and incremental updates (the newest
  entry wins). A file with damaged cross-reference data or a wrong object offset is rebuilt once by looking for
  `n g obj`, trailers and catalogs, and the last definition counts.
- Decoded (for structure): Flate with PNG and TIFF predictors, ASCIIHex, ASCII85, RunLength. Image filters are not
  decoded here; their streams are copied as they are. LZW and others fail with `pdf.unsupported`.
- Refused: encrypted files (`pdf.encrypted`, even with an empty password), files that are not PDFs
  (`pdf.not_pdf`), and anything past a limit (`pdf.limit`). Annotations and form fields of the source page are not
  read: a background is how the page looks.
- Limits, all overridable: file 20 MB; 1,000,000 objects; expansion 100:1 for a stream (up to 1 MiB for any);
  64 MB per decoded stream and 256 MB together; nesting 64; 100,000 pages; 1,000 cross-reference sections;
  50,000,000 steps (a token, an object, or 64 decoded bytes). There is no clock in the engine, so work is counted.
- White space and comments cost one step per 64 bytes, and the `endstream` markers of a file are found and charged
  once, however many streams have a wrong length. Output of ASCII85 and RunLength is collected up to the limit
  and checked before room is made. Objects that need each other (a length that is a stream whose length is one)
  stop at 100 deep with `pdf.limit`.
- Loops end: references are followed once, `Prev` and page-tree nodes are remembered, an object that needs itself
  fails, and an object stream cannot be inside one.
- Every failure is a `PdfParseError` with a `code` (`pdf.not_pdf`, `pdf.damaged`, `pdf.encrypted`,
  `pdf.unsupported`, `pdf.limit`, `pdf.no_page`). Anything else the parser throws is a bug, kept as the `cause` of a
  `pdf.damaged` error, and the fuzz tests fail on it. The codes join the catalog with 1.10.

## Consequences

- A blank scan that compresses over 100:1 in a small stream is refused only if it is decoded; copying a stream
  does not decode it.
- A binary stream that happens to hold `1 0 obj` can mislead a rebuild; the last definition wins.
- Hostile files are covered by mutation and truncation tests, not by a corpus of real attacks; real forms are
  checked by `bun run scripts/parse-pdf.ts`.
- Parse time is counted in steps, so a file at the limits still takes seconds; a worker should add its own timeout.
