# 0101. Bookmarks and a table of contents in HTML prints

- Status: accepted
- Date: 2026-12-15

## Context

PR.7a: print resolved `bookmarks` (default h1 to h3) but no HTML heading asked the engine for one, so prints
had no outline; `toc` was refused as not supported. The engine already builds the outline from blocks with
`bookmark` (ADR 0080) and a `toc` block of heading levels with page numbers and leaders (ADR 0081).

## Decision

- `HtmlOptions.bookmarks` lists heading levels; a heading of those levels with text gets `bookmark: true`.
  None by default, so plain HTML conversion is unchanged. Print passes `bookmarks`; header and footer HTML
  get none.
- `HtmlOptions.toc` (`levels`, `title`, `position`): `start` puts it first in the body; `marker` puts it in
  place of each `<div data-toc>`, and reports a document with none. The title is a bold paragraph 1.4 times
  the text size; the entries use a named style `toc` (the text's size and colour, at least 1.5 line height);
  an empty stack gives a gap after it, as a contents block must stand directly in the body.
- Print passes `toc` when `enabled`; header and footer HTML never take it.

## Consequences

- Entries have no links yet (the engine's contents are plain lines with page numbers); TOC levels and
  bookmark levels are separate options.
