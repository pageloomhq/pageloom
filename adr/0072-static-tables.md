# 0072. Static tables and merged cells

- Status: accepted
- Date: 2026-12-08

## Context

Item 2.4b asks for tables of fixed `rows` whose cells hold blocks, with `colspan` and `rowspan`, cell `valign`,
`background` and per-side `borders`, up to three header rows, a header column and row heights. The model had these
properties; the table plugin refused them. The design does not say how fixed rows meet the columns' own headers, a
binding, or alignment, and the engine resolved only the blocks of a container's `children`.

## Decision

- **Contract:** `BlockPlugin.holdsChildren` gains `'cells'`: the blocks are those of each cell of the block's `rows`,
  a cell covered by a merge being `null`. The engine resolves, checks and fills them as it does a stack's children.
  A table without `rows` holds none.
- **Static or bound:** a table has a `binding` or `rows`, not both. In a static table, `headerRows` (default 1)
  counts its first rows, which repeat together on later pages; the columns' `header`, `path`, `cell`, `footer` and
  `format`, and `rowStyleWhen`, are refused. A bound table keeps 0 or 1 header rows, from its columns.
- **Header column:** with `headerColumn`, the first column's cells are tagged `TH` with scope `Row` and shaded as
  header cells, in both kinds of table.
- **Row heights:** `rowHeights[i]` is the height of row `i` of `rows`, header rows included; bound tables refuse them.
  `min` is a least height; `exact` a set one, and content taller than it is an error rather than clipped.
- **Merges:** the `null` places must be exactly those a merge covers, and a merge may not join header rows to the
  rows under them. A merged cell is as wide as its columns and as high as its rows; one that needs more makes the last
  of its rows higher. No break falls inside a merge, so its rows move to a new page together. Merged cells take no
  part in `auto` widths.
- **Borders, collapsed:** a border set on a cell's side is drawn there, and the neighbour on that side leaves out its
  usual line. Where neither sets one, each cell outlines itself as before. Only solid colours.
- **Alignment:** a cell's `align`, and a column's `align` in a static table, are refused: the blocks in a cell align
  their own text, and a plugin cannot give its children a base style. `valign` places them in the cell's height.
- Cell padding stays 4 pt (the design suggests 6) so that existing tables keep their layout.

## Consequences

- Bound tables render the same bytes as before.
- A cell holds any block, so tables can hold tables; how one splits across pages comes with 2.4c.
- Cell alignment needs a later contract change (a base style for children) and its own ADR.
- The PDF structure has no `RowSpan` or `ColSpan` attributes yet.
