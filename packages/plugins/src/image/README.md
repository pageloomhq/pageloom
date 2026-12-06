# Image

A PNG or JPEG from an asset (`{ "kind": "asset", "assetId": "logo" }`) or one the data names
(`{ "kind": "binding", "path": "photo" }`, where the data holds `"asset:<id>"`).

- In flow it stands at its pixels at 96 to the inch, made smaller to fit the width and a page's room, never
  larger. `align.x` places it, centred unless set; `spaceBefore` and `spaceAfter` of its style add room.
- In a canvas, underlay or overlay frame, `fit` applies: `contain` (default), `cover`, `stretch` or `none`, placed
  by `align`. What reaches outside the frame is cut off.
- `opacity` and `cornerRadius` apply to what shows. Never divided between pages.
- In an `auto` column it may be squeezed, to no less than 36 pt.
- It is made smaller for the page's room, not for what stands around it: a picture nearly as high as a page in a
  stack or row with padding is an error (`render.block_too_tall`), until containers pass on what room is left
  (item 2.2). In a header or footer it is not limited by height.
- An asset ID from data has at most 256 letters, digits, `.`, `_` or `-`.
- Errors: web addresses and inline data (not built), `maxDpi` and `adjust` (not built), and the engine's own
  `image.*` codes. A document holds at most 500 different images; each distinct file counts once towards 100
  megapixels and 100 MB together.
- Spacing that leaves no room on a page, and a picture that would be far larger than any page, are errors.
- `alt` is the description a screen reader reads (adr/0051). An image with none is decoration: a reader skips it,
  and the linter warns.

```json
{ "id": "logo", "t": "image", "source": { "kind": "asset", "assetId": "logo" } }
```
