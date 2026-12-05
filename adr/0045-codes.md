# 0045. QR codes and barcodes

- Status: accepted
- Date: 2026-12-05

## Context

The model gives `qr` and `barcode` a value and an optional symbology, and no size. Item 1.6 needs QR, Data
Matrix, PDF417, Aztec and linear codes as vectors. Encoding is slow: a QR code of 25 characters took 5 ms and one
of 2,300 took 280 ms, and data can make 50,000 blocks.

## Decision

- Symbols come from `@bwip-js/generic` 4.11.4 (MIT, no dependencies), which gives modules and bar widths that we
  draw as paths. `zxing-wasm` 3.1.7 reads them back, in tests only, from its installed WebAssembly.
- Symbology names are those the pdfme conversion writes (adr/0008), with `datamatrix` and `aztec`; QR is `t: 'qr'`.
- In a frame a 2D symbol keeps its shape and is centred; linear bars fill the frame. In flow a module is 1.5 pt,
  smaller to fit the width, and linear bars are 36 pt high. Under 0.5 pt a module is an error.
- The quiet zone is part of the block; modules take the style's colour, with no background. QR uses level M or
  better, Data Matrix 1 module of quiet zone, PDF417 2 and Aztec none; their other settings are the encoder's.
  An Aztec value is at most 1,000 bytes of UTF-8: encoding follows bytes, not characters, and 3,000 took 0.7 s
  each, so a document of them ran for 52 s.
- Text beyond ASCII is stored as UTF-8 with ECI 26, in every 2D kind but GS1, which holds ASCII only. Code 128
  refuses it: it has no such mark here, and `é` read back as two other characters.
- Linear codes print their value, or the digits with the check digit, on a centred line under the bars, left to
  right and shrunk to fit them down to 5 pt; the usual grouped EAN and UPC layout is left for later.
- EAN, UPC and ITF-14 take digits only: the encoder reads a space as the start of an add-on, or drops it.
- Japan Post prints nothing. Only the way each bar reaches is taken from the encoder; the measures, the 8 to 11.5
  point sizes, the 2 mm clear space and the hyphens left out are those of Japan Post's manual.
  A value that cannot be encoded is an error (`render.symbol`), and is not repeated in the message.
- Contract addition: a plugin declares `{ kind: 'symbol', value }` among its resources. A document encodes at most
  6,000 codes with 200,000 bytes of UTF-8 in all (`render.symbol_limit`), counted before anything is encoded. A
  plugin encodes each value once per document.
- A document draws at most 5,000,000 path segments (`render.draw_limit`). Runs that reached it held up to
  about 650 MB.
- Measured at these limits, the slowest documents took about 22 s (86 QR codes of 2,300 characters; 199 Aztec
  codes of 1,000 bytes took 17 to 20 s).

## Consequences

- The encoder adds about 266 KB gzipped to a bundle with these plugins.
- About 6,000 QR codes of a short address reach both the code limit and the segment limit.
- A GS1 value may not hold `(` within a field, and the encoder's rules on which identifiers go together apply.
- Japan Post is read by no reader here: its bar patterns and check digit are unverified.
