# 0069. The pages underlay and overlay items stand on

- Status: accepted
- Date: 2026-12-07

## Context

Item 2.3 asks for underlays and overlays per kind of page: a "Copy" stamp on all but the first page, a signature seal
on the last, marks at the outer corner of odd and even pages. Underlay and overlay items stood on every page of their
section.

## Decision

- `Section.underlay` and `.overlay` hold `PageItem`s: a `CanvasItem` with `pages?: 'all' | 'first' | 'rest' | 'odd' |
  'even' | 'last'` (default `all`). `first`, `rest` and `last` are pages of the section; `odd` and `even` are pages of
  the document, as for headers and footers. One kind per item: an item on two kinds is two items.
- `pages` is not on `CanvasItem`, so the items of a canvas block, which stand once where the block is, cannot have it;
  the schema refuses it there.
- Which items stand on a page is decided after the pages are broken; it never changes the room for content. The engine
  keeps the kinds beside the section's setup, so the pagination contracts do not change.

## Consequences

- Additive to the model: templates without `pages` render as before.
- An item on no page of a short section (`rest` on a one-page section) is laid out nowhere and costs nothing.
