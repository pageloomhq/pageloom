# 0073. Table rows that divide

- Status: accepted
- Date: 2026-12-08

## Context

Item 2.4c: "a row taller than space left moves whole if it fits the next page, else splits between lines"
(`allowRowSplit`), and "a row taller than a page splits between lines, always", with a render-report note. Rows
never divided: a table offered breaks only between rows, so a row taller than a page was an error. A static cell
holds blocks of other types, which only their own plugins can divide, and a plugin could not ask for that.

## Decision

- **Which rows:** a table offers breaks inside a row (`inside-row`) only when the row is taller than a page's room
  (`ctx.pageRoom`) under its repeated header rows. Any other row moves whole, as before. Header rows that repeat,
  and rows joined by a merge, never divide; a merge taller than a page stays an error.
- **Where:** at the end of any cell's line, or of a block in a static cell, or at a break within such a block. Each
  cell divides at its own last break above the cut, so cells need not line up; the rest of each cell continues at
  the top of the next part, which may divide again. A row taller than a page keeps its cells' content at the top
  (`valign` is not applied to it).
- **Contract:** `LayoutContext.split(box, at)` divides a box made by `layoutChildren` through its own plugin, as the
  paginator does. A table in a cell repeats its header rows at the top of its later part. The minimum rows and
  orphans of a block inside a cell are not checked.
- **Paginator:** an `inside-row` break is not held to the box's minimum rows, which a row taller than a page cannot
  keep. One that costs more than 0 is taken only where the box stands at the top of its page.
- **`allowRowSplit`:** on (the default), the row's breaks cost 0, so it starts dividing on the page where it falls.
  Off, they cost 1, so the row first moves to a page of its own, then divides.
- **Report:** a `row-split` adjustment (`blockId`, `page`) for each page at whose foot a table's row was divided.

## Consequences

- Templates whose rows all fit a page lay out as before; existing goldens are unchanged.
- A row in a header or footer (no page room) never divides.
- Images in a cell are not scaled to fit a page yet: a picture taller than a page stays an error.
- A divided row may leave a single line of a paragraph at the foot of a page.
