# Grid

Cells filled row by row into columns; each row is as high as its highest cell.

- At most 100 columns.
- `columns` (a count) or `widths` (one for each column, as for a row), or both if they agree.
- `align`: `stretch` (default), `start`, `center` or `end`, down each row.
- `gap` between columns and between rows; `padding`, `background` and `border` as for a stack.
- Divides between rows. A row taller than a page is an error (item 2.2).

```json
{ "id": "labels", "t": "grid", "columns": 3, "gap": 8, "children": [] }
```
