# Stack

Blocks one under another. `gap` between them, `padding` around them, a solid `background` and a solid `border`
per side, drawn just inside the box.

- Divides between children only. Each part has the whole padding, background and border.
- A child that can itself divide, such as a table, does not divide inside a stack yet (item 2.2).
- Page-break settings on a block inside a stack, and a style on the stack, are `render.unsupported`.
- `align` other than `stretch` is not built.

```json
{ "id": "box", "t": "stack", "gap": 4, "padding": { "top": 8, "right": 8, "bottom": 8, "left": 8 },
  "background": { "kind": "solid", "color": "#eef2f7" }, "children": [] }
```
