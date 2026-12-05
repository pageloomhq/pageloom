# Barcode

A code of the kind `symbology` names, of a text from the template or the data, drawn as vectors.

| `symbology` | Code | Quiet zone, in modules |
|---|---|---|
| `datamatrix` | Data Matrix | 1 |
| `gs1datamatrix` | GS1 Data Matrix | 1 |
| `pdf417` | PDF417 | 2 |
| `aztec` | Aztec | 0, as it needs none |

- A GS1 value gives each identifier in brackets, such as `(01)09521234543213(10)AB12`. Check digits are verified,
  not added. Some legal data is refused: a `(` within a field, which has no escape here, and identifiers without
  the ones the encoder requires beside them, such as a batch (10) without a product (01).
- Text beyond ASCII is stored as UTF-8 and marked as such in the symbol.
- Sizes, colour, errors and limits are those of [`qr`](../qr/README.md). A PDF417 module is as wide as it is high,
  and each of its rows is three modules high.
- The encoder chooses error correction and shape; neither can be set.
- An Aztec value is at most 1,000 bytes of UTF-8 (about 330 Hindi or Chinese characters): a longer one takes
  too long to encode.
## Linear kinds

| `symbology` | Code | Takes | Printed under the bars |
|---|---|---|---|
| `ean13`, `ean8`, `upca`, `upce` | EAN and UPC | digits, with or without the check digit | all digits |
| `itf14` | ITF-14 | 13 or 14 digits | all 14 |
| `code39` | Code 39 | capitals, digits and ``-. $/+%`` | the value |
| `code128` | Code 128 | ASCII | the value, control characters as spaces |
| `nw7` | Codabar | digits and ``-$:/.+``, between A, B, C or D | the value |
| `japanpost` | Japan Post | digits, capitals and `-` | nothing |

- A missing check digit is added; a wrong one is an error.
- In flow a module is 1.5 pt, smaller to fit the width, and bars are 36 pt high, with the text under them in the
  block's style, centred. In a frame the bars and the text fill it. Bars under 8 pt high are an error.
- Quiet zones are left at each side, none above or below.
- Japan Post has bars of its own heights, so it keeps its shape, as the 2D codes do.
- The text is one line centred under the bars: EAN and UPC digits are not split into groups, their guard bars are
  not longer, and ITF-14 has no bearer bars.

```json
{ "id": "ticket", "t": "barcode", "symbology": "aztec", "value": { "binding": "ticketCode" } }
```
