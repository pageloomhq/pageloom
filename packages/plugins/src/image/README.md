# Image

A PNG or JPEG from an asset (`{ "kind": "asset", "assetId": "logo" }`) or one the data names
(`{ "kind": "binding", "path": "photo" }`, where the data holds `"asset:<id>"`).

- In flow it stands at its pixels at 96 to the inch, made smaller to fit the width and a page's room, never
  larger. `align.x` places it, centred unless set; `spaceBefore` and `spaceAfter` of its style add room.
- In a canvas, underlay or overlay frame, `fit` applies: `contain` (default), `cover`, `stretch` or `none`, placed
  by `align`. What reaches outside the frame is cut off.
- `opacity` and `cornerRadius` apply to what shows. Never divided between pages.
- In an `auto` column it may be squeezed, to no less than 36 pt.
- Errors: web addresses and inline data (not built), `maxDpi` and `adjust` (not built), and the engine's own
  `image.*` codes. A document holds at most 500 different images of 100 megapixels together.
- `alt` is not yet written to the PDF (item 1.8).

```json
{ "id": "logo", "t": "image", "source": { "kind": "asset", "assetId": "logo" } }
```
