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
- Linear kinds (`ean13`, `code128` and the rest) are not built yet and are errors.

```json
{ "id": "ticket", "t": "barcode", "symbology": "aztec", "value": { "binding": "ticketCode" } }
```
