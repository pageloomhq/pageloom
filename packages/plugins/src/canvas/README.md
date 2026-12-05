# Canvas

Blocks placed by frames. `height` is in points, or `page`: the room for content on a page of the section, inside
margins, header and footer. Not `page` in a header or footer.

- Each item has a `frame` (`x`, `y`, `w`, `h` from the canvas's top left) and one `block`. An `if`, `repeat` or
  component as an item shows at most one block; put several in a `stack`. An item that shows nothing is left out.
- Content taller than its frame runs on below it; shorter content stays at the top. Nothing is clipped or shrunk.
- `pushDown`: the item moves down by the most that any item whose frame ends at or above its top has grown,
  together with what pushed that item. Sideways position does not matter. Nothing is ever pulled up.
- Content that ends below the canvas, and a canvas taller than a page, are errors. A canvas never divides.
- Content may stand above the canvas's top (a negative `y`), and is drawn there.
- At most 2,000 items, and frames within 1,000,000 pt. Rotation is not built.

```json
{ "id": "c", "t": "canvas", "height": "page", "children": [
  { "frame": { "x": 0, "y": 0, "w": 200, "h": 20 }, "block": { "id": "a", "t": "paragraph", "runs": [] } }] }
```
