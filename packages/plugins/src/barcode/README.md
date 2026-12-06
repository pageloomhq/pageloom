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
- `alt` is read to screen readers; without it the code reads as "Barcode", never as its value.
- The encoder chooses error correction and shape; neither can be set.
- An Aztec value is at most 1,000 bytes of UTF-8 (about 330 Hindi or Chinese characters): a longer one takes
  too long to encode.
## Linear kinds

| `symbology` | Code | Takes | Printed under the bars |
|---|---|---|---|
| `ean13`, `ean8`, `upca`, `upce` | EAN and UPC | digits only, with or without the check digit | all digits |
| `itf14` | ITF-14 | 13 or 14 digits only | all 14 |
| `code39` | Code 39 | capitals, digits and ``-. $/+%`` | the value |
| `code128` | Code 128 | ASCII | the value, control characters as spaces; every space is kept |
| `nw7` | Codabar | digits and ``-$:/.+``, between A, B, C or D | the value |
| `japanpost` | Japan Post | a 7-digit postal code, then the address number in digits, capitals and `-` | nothing |

- A missing check digit is added; a wrong one is an error.
- In flow a module is 1.5 pt, smaller to fit the width, and bars are 36 pt high, with the text under them in the
  block's style, centred. In a frame the bars and the text fill it. Bars under 8 pt high are an error.
- Quiet zones are left at each side, none above or below, except by Japan Post.
- Japan Post follows [Japan Post's manual](https://www.post.japanpost.jp/service/search/zipcode/zipmanual/p12.html):
  the hyphen within the postal code and the one before the address number are left out; bars keep their measures,
  between its 8 and 11.5 point sizes, with at least 2 mm clear on all sides. It keeps its shape in a frame. The
  encoder's bar patterns and check digit have not been checked against Japan Post.
- The text under the bars is always set left to right, and made smaller to fit them, down to 5 pt.
- The text is one line centred under the bars: EAN and UPC digits are not split into groups, their guard bars are
  not longer, and ITF-14 has no bearer bars.

```json
{ "id": "ticket", "t": "barcode", "symbology": "aztec", "value": { "binding": "ticketCode" } }
```
