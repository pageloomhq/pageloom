# Table

Rows from data. Properties: `binding` (the path of a list), `columns` (`header`, `path` or `cell`, `format`,
`width`, `min`, `align`, `footer`), `headerRows` (0 or 1, default 1), `repeatHeaderRows` (default true),
`minRowsTop` and `minRowsBottom` (default 2), `whenEmpty` (`row`, the default, or `hide`), `footer`
(`lastPage`, the default, or `none`) and `rowStyleWhen`.

- A column shows its `path` in each row, with its `format`, or its `cell`: text, `field` and `break` runs, where a
  field's path is read from the row's item (adr/0071).
- `rowStyleWhen` rules are read for each item; the styles of those that hold apply to the row, later over earlier.
- A footer row, made of the columns' `footer` runs (fields read from the data, not an item), follows the last row,
  on the last page only. There is no break between it and the last row.
- Widths are points, percentages, `auto` or `fill` (the default). `auto` columns take what their content needs,
  `fill` columns share what is left; a column that would get less than its `min` gets the `min`.
- Pages break between rows only. The header repeats on later pages, and no page ends with the header alone.
  Rows are never split, whatever `allowRowSplit` says, so a row taller than a page is an error.
- A word wider than its column is an error.
- Header and footer cells are shaded. Every cell has a thin border.
- Not yet (item 2.4): static rows, a footer on every page, carried totals, continuation rows, row splitting,
  header columns, row heights and dynamic columns. A template that uses them is rejected.
- Tag: `Table`; rows and cells are tagged by item 1.8.

```json
{ "id": "lines", "t": "table", "binding": "items",
  "columns": [{ "header": [{ "r": "text", "text": "Item" }], "path": "description" },
              { "header": [{ "r": "text", "text": "Amount" }], "path": "amount", "width": 80, "align": "end" }] }
```
