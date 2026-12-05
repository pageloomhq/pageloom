# Row

Blocks side by side, as high as the highest.

- `widths`, one for each child in order: points, `"30%"` (of the width left by the gaps), `auto` (what the
  content needs) or `fill` (the default, an equal share of the rest). A child without a width fills; widths
  beyond the children are not used. A child hidden by an `if` takes its place with it, so later widths move
  up: give the `if` an `else` to keep them in place.
- `align`: `stretch` (default), `start`, `center` or `end`, down the row.
- `gap`, `padding`, `background` and `border` as for a stack.
- `stretch` does not reach into a row inside a row: its own cells keep their height (item 2.2).
- A row moves to the next page whole; one taller than a page is an error. Dividing a row is item 2.2.

```json
{ "id": "head", "t": "row", "gap": 12, "widths": ["fill", 140], "children": [] }
```
