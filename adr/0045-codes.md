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
  better. A value that cannot be encoded is an error (`render.symbol`), and is not repeated in the message.
- Contract addition: a plugin declares `{ kind: 'symbol', value }` among its resources. A document encodes at most
  10,000 codes with 500,000 characters in all, counted before anything is encoded. A plugin encodes each value
  once per document.
- A document draws at most 5,000,000 path segments (`render.block_limit`). About 450 MB was in use when a run
  reached it.

## Consequences

- The encoder adds about 266 KB gzipped to a bundle with these plugins.
- The segment limit is reached before the code limit: about 6,000 QR codes of a short address fit in a document.
- Readers guess that non-Latin QR text is UTF-8, as the symbol does not say so.
- Not read by `zxing-wasm`, so checked only by hand: Japan Post.
