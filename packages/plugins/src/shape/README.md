# Shape

A `line`, `rect` or `ellipse` that takes its size from the frame it stands in: an item of a canvas, underlay or
overlay. Anywhere else it is an error, also inside a stack or row within such a frame.

- `rect` and `ellipse` fill the frame. `line` runs from its top left to its bottom right: a frame of no height
  gives a line across, one of no width a line down.
- `stroke` is centred on the outline, so half of it falls outside the frame. `fill` is not allowed on a line.
  Solid colours only. With neither, or a stroke of no width and no fill, nothing is drawn.
- It keeps the frame's height: it never grows, so a rectangle behind growing content does not stretch.
- Where a dashed `rect` or `ellipse` starts and ends in the middle of a dash, viewers differ in how they join it.
- `path` shapes and rotation are not built.

```json
{ "id": "box", "t": "shape", "kind": "rect", "stroke": { "width": 1, "paint": { "kind": "solid", "color": "#000000" } } }
```
