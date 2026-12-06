# QR code

A QR code of a text, written in the template or read from the data (`{ "binding": "invoice.url" }`), drawn as
vectors.

- Error correction level M or better. Text beyond ASCII is stored as UTF-8 and marked as such in the symbol.
- The quiet zone of 4 modules is part of the block. The modules take the style's `color`, otherwise black, with
  nothing behind them: a light colour or a dark background may not scan.
- In a canvas, underlay or overlay frame it keeps its shape, as large as fits, in the middle.
- Elsewhere a module is 1.5 pt, smaller if the width asks, and it stands at the left. `spaceBefore` and
  `spaceAfter` of the style add room; `styleWhen` applies. Never divided between pages.
- In an `auto` column, what shares the row does not squeeze it below its usual size.
- Errors (`render.symbol`): an empty value, one too long for a QR code or holding half of a character, and a
  module that would be under 0.5 pt.
- A document encodes at most 6,000 codes with 200,000 bytes of UTF-8 in all (`render.symbol_limit`).
- `alt` is read to screen readers; without it the code reads as "QR code", never as its value.
- `symbology` is for `barcode` blocks and is refused here. No logo, other correction levels or alternative text.

```json
{ "id": "pay", "t": "qr", "value": { "binding": "paymentUrl" } }
```
