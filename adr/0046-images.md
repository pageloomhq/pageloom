# 0046. Images

- Status: accepted
- Date: 2026-12-05

## Context

Item 1.7 is stage I0 of the image design: pictures in a PDF, each held once. The display list already had `image`,
`clip` and `opacity`, which no backend drew. The platform cleans images before the engine sees them, but the
engine must still be safe with any bytes.

## Decision

- `packages/pdf` reads what an image is from its bytes. A JPEG goes into the file as it is (baseline, extended or
  progressive, 8 bits, grey or three channels). CMYK is an error: converting colour is the platform's job.
- PNG of every colour type, depth and interlacing is decoded with `fflate` into 8-bit samples, with transparency as
  a soft mask. 16-bit samples keep their upper byte. Rows are written with PNG's "up" predictor.
- No new dependency. At most 50 megapixels and 16,384 px a side, checked from the header before any pixel is read,
  and no more is unpacked than the header's size asks.
- A document holds at most 100 megapixels of images and 500 distinct ones, counted by the engine (not built
  yet). One 49-megapixel PNG took 5 to 18 s and 0.5 to 1.7 GB to decode and compress.
- One object for each file, by the hash of its bytes, however many pages and IDs show it. An image is read when a
  page first shows it, before any of that page is written.
- `clip` narrows what is drawn until `restore`. `opacity` replaces the opacity set before, for fill and stroke.
- Neither backend turns an image by its EXIF data or converts its colours, and an enlarged image is not smoothed.
- Not part of 1.7: SVG (built separately), web addresses and base64 data (stage I2), `maxDpi` and `adjust` (stage
  I3, refused until then).

## Consequences

- Metadata in a JPEG, such as a place of a photograph, stays in the PDF: removing it is the platform's job.
- Two JPEG decoders smooth colour edges differently, which shows when a very small JPEG is enlarged many times.
- An image's colour profile is not carried into the PDF.
