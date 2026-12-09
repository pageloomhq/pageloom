# Columns

Blocks that flow down one column, then the next, then onto the next page (adr/0076). `count` columns of
`widths` (relative weights, equal by default) with `gap` between them.

- A column is filled to the page and then the next; the last part of the flow is balanced, so a short flow
  fills the columns evenly.
- In equal columns a paragraph divides between lines, from one column to the next. In columns of other widths
  a block moves whole, since a part of it would be set at the wrong width. A block that has rows to repeat
  (a table) or `keepTogether` moves whole too, and one taller than a column is an error.
- `breakBefore` and `breakAfter` of `column` on a block inside end the column. `keepWithNext`, `keepTogether`,
  `orphans`, `widows` and `allowSplit` are carried out too; other page-break settings inside are
  `render.unsupported`. Outside `columns` a `column` break is refused.
- More column breaks than columns is an error: a break to a column on the next page is not built.
- A style on the block, padding, background and a rule between columns are not built.

```json
{ "id": "cv", "t": "columns", "count": 2, "gap": 18, "widths": [1, 2], "children": [] }
```
