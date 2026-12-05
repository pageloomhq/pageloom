# Horizontal rule

A line across whatever holds it.

- 0.75 pt thick, in the `color` of its style, otherwise black.
- 4 pt of room above and below; `spaceBefore` and `spaceAfter` of its style replace these. `styleWhen` applies.
- Never divided between pages.
- It asks for no width, so in an `auto` column it is as wide as what shares the column; alone there it has no
  width and does not show.

```json
{ "id": "line", "t": "horizontalRule" }
```
