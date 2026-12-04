# Stack

Blocks one under another. `gap` between them, `padding` around them, a solid `background` and a solid `border`
per side, drawn just inside the box.

- A child with no height adds no gap.
- Divides between children only, with something to see on both sides. Each part has the whole padding,
  background and border.
- A border is drawn over the padding: padding narrower than the border puts text on the line. A border wider
  than the box is left out.
- A child that can itself divide, such as a table or another stack, does not divide inside a stack yet
  (item 2.2).
- Dividing a very wide stack takes time with the square of its children over its pages.
- Page-break settings on a block inside a stack, and a style on the stack, are `render.unsupported`.
- `align` other than `stretch` is not built.

```json
{ "id": "box", "t": "stack", "gap": 4, "padding": { "top": 8, "right": 8, "bottom": 8, "left": 8 },
  "background": { "kind": "solid", "color": "#eef2f7" }, "children": [] }
```
