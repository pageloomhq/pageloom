# Table

Rows from data, or fixed rows of blocks. Properties: `binding` (the path of a list) or `rows`, `columns` (`header`, `path` or `cell`, `format`,
`width`, `min`, `align`, `footer`), `headerRows` (0 or 1, default 1), `repeatHeaderRows` (default true),
`minRowsTop` and `minRowsBottom` (default 2), `whenEmpty` (`row`, the default, or `hide`), `footer`
(`lastPage`, the default, `everyPage` or `none`), `rowStyleWhen`, `headerColumn`, `rowHeights`, `carryForward`
and `continuationRows` (`top`, `bottom`).

- A static table's `rows` hold cells of blocks, with `colspan`, `rowspan`, `valign`, `background` and per-side
  `borders`; a place a merge covers is `null`. Its first `headerRows` rows (0 to 3) are its header. Its columns give
  only widths (adr/0072).
- A merged cell is as high as its rows, and makes the last of them higher if it needs to. Rows joined by a merge move
  to a new page together.
- `rowHeights` (static tables): `min` or `exact` for each row; content taller than an exact height is an error.
- `headerColumn`: the first column's cells head their rows, and are shaded.
- A border set on a cell's side replaces its neighbour's line there.

- A column shows its `path` in each row, with its `format`, or its `cell`: text, `field` and `break` runs, where a
  field's path is read from the row's item (adr/0071).
- `rowStyleWhen` rules are read for each item; the styles of those that hold apply to the row, later over earlier.
- A footer row, made of the columns' `footer` runs (fields read from the data, not an item), follows the last row,
  on the last page only, or with `everyPage` closes every page too. There is no break between it and the last row.
- `carryForward` names the `path` of a column whose values are totalled exactly at each break (adr/0074): the part
  above ends with a "Carried forward" row and the next begins, under the header, with a "Brought forward" row, the
  total in the column's format. `continuationRows.bottom` and `.top` replace those labels. Without `carryForward`,
  they are notes across the table at each break. A row divided between pages counts in its last part. Bound tables
  only.
- Widths are points, percentages, `auto` or `fill` (the default). `auto` columns take what their content needs,
  `fill` columns share what is left; a column that would get less than its `min` gets the `min`.
- Pages break between rows. The header repeats on later pages, and no page ends with the header alone.
  A row a page holds moves to the next page whole. A row taller than a page divides between the lines of its
  cells, each cell at its own last line above the break, and the render report notes it (`row-split`). A block in
  a cell divides by its own rules; a table in a cell repeats its header (adr/0073). With `allowRowSplit` off, such
  a row first moves to a page of its own. Rows joined by a merge never divide, so a merge taller than a page is
  an error.
- A word wider than its column is an error.
- Header and footer cells are shaded. Every cell has a thin border.
- Not yet (item 2.4): dynamic columns and a cell's `align`. A template that uses them is rejected.
- Tag: `Table`; rows and cells are tagged by item 1.8.

```json
{ "id": "lines", "t": "table", "binding": "items",
  "columns": [{ "header": [{ "r": "text", "text": "Item" }], "path": "description" },
              { "header": [{ "r": "text", "text": "Amount" }], "path": "amount", "width": 80, "align": "end" }] }
```

## Groups and columns from data (adr/0075)

- `groups: { by, header?, subtotal?: { label?, columns } }` sets a heading row over each run of adjacent items
  with equal `by` values (the data is not sorted for you), and, with `subtotal`, a row under it with the exact sums
  of the named columns. A heading stays with its first row, a subtotal with its last, and a group that goes on
  over a page break shows its heading again. Group rows are not counted in `carryForward`.
- `columnsFrom: { binding, header, cell, insertAfter?, max? }` adds a column for each item of the list at
  `binding`. `header` is read from that item; fields in `cell` read the row's item, with `$column` in a path as the
  column's place (`sales.$column`). More than `max` (default 12) is an error.
- Static tables refuse both.
