# 0080. Bookmarks and the outline

- Status: accepted
- Date: 2026-12-10

## Context

Item 2.6d. `bookmark?: boolean | string` is on every block ("PDF outline entry") and the engine refused it. The PDF
writer had named destinations for links and no outline.

## Decision

- **Which blocks.** A block with `bookmark` of `true` or a string is in the outline; others are not (a template may
  later ask for every heading). `true` takes a heading's text, or a captioned block's caption text, fields read;
  on another block it is an error. A string is the title as written. An empty title is an error.
- **Order and levels.** Entries stand in the order their blocks first stand on the pages. A heading's level is its
  own (1 to 6); another block is one level under the entry before it. In the file an entry is inside the nearest one
  before it of a lower level, so levels may be skipped.
- **Engine.** `LaidOutDocument.outline` lists `{ blockId, title, level, page }`; an entry leads to its block's
  anchor, which the draw step emits as it does for the target of a link. `writeDocument` gives the writer the items.
- **PDF.** `createPdfWriter` takes `outline: { title, level, destination }[]` (at most 10,000 items, levels 1 to
  6, a title, a destination that one page of the file has). It writes the `/Outlines` tree with each item open,
  `/Dest` as the same `[page /XYZ x y null]` the named destinations hold, and sets `/PageMode /UseOutlines` so a
  reader shows the panel. A file with no items has none of it.

## Consequences

- The `pdf` package depends on nothing new; the engine maps its entries to the writer's items.
- No golden changes: an outline is not on the page. Tests read the entries and the PDF's objects.
- A template with no bookmark writes the same bytes as before.
