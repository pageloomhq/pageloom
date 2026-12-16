# 0127. Linearized output

- Status: accepted
- Date: 2026-12-16

## Context

PR.13 (1.x). The spec asks for optional linearized ("fast web view") output (ISO 32000-1 Annex F). The writer
streams pages as they are laid out, so it cannot know the first page's objects or the file's hint
tables up front.

## Decision

- **Where:** `linearizePdf(bytes)` in `@pageloom/pdf` rewrites a finished, unencrypted file. Print's
  `output.linearized: true` (CLI `--linearize`) holds the file, as signing does, then rewrites it.
- **Order and numbers:** qpdf's reading of Annex F, so `qpdf --check-linearization` is the reference:
  - objects get a category (catalog, open-document keys, first page private or shared, other pages private
    or shared, page tree, outlines, other); the lower category wins;
  - the second half (parts 7, 8 and 9) is numbered from 1;
  - then come the linearization dictionary, part 4, the hint stream and part 6;
  - each page's objects are numbered in a row from its page object.
  Inherited page attributes are written onto each page. Unreachable objects are left out. Strings are
  written in hex, and numbers to ten decimals at most.
- **One pass:** hint-table offsets leave the hint stream out (Annex F), so we lay out the file without it,
  build the tables, and then insert the stream. The linearization dictionary is padded to 200 bytes inside
  the object, and the first trailer's `/Prev` to a fixed width, so nothing moves. Output stays
  deterministic.
- **Hint tables:**
  - page offsets with content lengths equal to page lengths (implementation note 127);
  - shared objects with one object per group, part 6 first, then part 8;
  - an outline table when there are bookmarks;
  - uncompressed.
- **Refused for now:** with `output.password`, because the parser reads no encrypted files, and with
  `output.signature`, because an incremental update would undo the linearization.

## Consequences

- Linearized files are checked by a test that reads the hint tables back, as qpdf's checks do. poppler
  reports `Optimized: yes`, and veraPDF passes PDF/A-2b on a linearized file.
- Memory for a linearized print is the size of the file, not flat.
