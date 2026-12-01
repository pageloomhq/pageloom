# Table

Rows from data. Properties: `binding` (the path of a list), `columns` (`header`, `path`, `width`, `align`),
`headerRows` (0 or 1, default 1), `repeatHeaderRows` (default true), `minRowsTop` and `minRowsBottom`
(default 2), `whenEmpty` (`row`, the default, or `hide`).

- Widths are points, percentages or `fill` (the default); `fill` columns share what is left.
- Pages break between rows only. The header repeats on later pages, and no page ends with the header alone.
  Rows are never split, whatever `allowRowSplit` says, so a row taller than a page is an error.
- A word wider than its column is an error.
- Header cells are shaded. Every cell has a thin border.
- Not yet (item 2.4): static rows, cell content, formats, footers, carried totals, continuation rows, row
  splitting, automatic widths and dynamic columns. A template that uses them is rejected.
- Tag: `Table`; rows and cells are tagged by item 1.8.

```json
{ "id": "lines", "t": "table", "binding": "items",
  "columns": [{ "header": [{ "r": "text", "text": "Item" }], "path": "description" },
              { "header": [{ "r": "text", "text": "Amount" }], "path": "amount", "width": 80, "align": "end" }] }
```
