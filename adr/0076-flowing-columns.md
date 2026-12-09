# 0076. Flowing columns

- Status: accepted
- Date: 2026-12-09

## Context

Item 2.5: the `columns` block (`count`, `widths`, `gap`, children) flows its children from column to column and
then to the next page, and `breakBefore` and `breakAfter` take `column`. The paginator breaks pages by the
opportunities a box reports; one box holds all the columns of a page.

## Decision

- **One box for the flow.** A `columns` box holds the columns of one part, as children placed by column. Its
  content keeps the queue of what it holds (blocks not yet laid out, or the rest of a divided box), so any part
  can be set again at another height.
- **Break opportunities are column heights.** `fragment(box, {at})` fills the columns, each up to `at` high, and
  sets what is left again as the next part. The opportunities are the heights at which a column may end: after a
  block, or inside one that may divide (paragraph lines), in a column of each width. The paginator takes the
  latest that fits the room, as for any box; a part that fits whole is balanced to the least height at which
  the flow fits its columns.
- **Widths** are relative weights (`widths`), the gap is taken out first. A block divides between columns only
  when all are equal; otherwise it moves whole, to the next column or page. Boxes with `repeat` or `breakFoot`
  (tables) and `keepTogether` boxes also move whole.
- **Column breaks** end a column. Their number may not exceed the columns less one (a break to a column of the
  next page is not built); the block validates it.
- **Engine:** blocks directly in `columns` may carry `column` breaks and the keep rules `keepTogether`,
  `keepWithNext`, `orphans`, `widows` and `allowSplit` (the engine's refusal of rules on inner blocks makes
  this exception); a `column` break elsewhere is refused as before. No contract change.

## Consequences

- Dividing a flow sets its columns again for each part: time grows with the size of the flow times its pages.
- Tables in columns do not divide; a table taller than a column is an error.
- Orphans and widows are honoured inside columns; the minimum rows of a table are not, as tables move whole.
