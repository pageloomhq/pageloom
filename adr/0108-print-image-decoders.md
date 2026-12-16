# 0108. Image decoders for print

- Status: accepted
- Date: 2026-12-16

## Context

PR.9: the spec's `@pageloom/print-images` add-on reads WebP, GIF, AVIF, TIFF and BMP, "converted on load".
The engine and PDF writer embed PNG and JPEG only, and must not grow other formats.

## Decision

- **Contract:** `ImageDecoder = { formats, matches(bytes), decode(bytes) → PNG bytes }`, passed in
  `resources.decoders`. The print converts before layout, so the engine only ever sees PNG and JPEG.
- **Where:** data URLs and fetched images that are not PNG or JPEG but match a decoder are listed by a pass
  and converted before the next, like fetches (up to three passes: list, fetch, convert). Converted
  files are kept by data URL or URL. The caller's own `resources.images` are converted too. A decoder that
  throws, returns something not PNG, or a PNG over 200 MB warns `resource.image_unsupported` and the image
  is left out (an error when strict, and always for `resources.images`, which the template names).
- **Package:** `packages/print-images`, portable except `src/server.ts`; no internal dependencies.
  BMP and GIF are our own code. TIFF uses utif2 4.1.0 (with pako); WebP and AVIF use @jsquash/webp 1.5.0 and
  @jsquash/avif 2.1.1 (with wasm-feature-detect), approved on 2026-12-16. Their WebAssembly is given by the
  host (`imageDecoders({ webp, avif })`); `imageDecodersFromDisk()` reads it on Bun and Node.
- **Output:** RGBA to PNG, filter 0, zlib level 6, RGB when every pixel is opaque: deterministic.
- **Limits:** a side over 30,000 pixels or more than 50 million pixels is refused before decoding, from
  the file's header (WebP chunks, the AVIF `ispe` box, TIFF tags, BMP and GIF headers).
- `@pageloom/print` does not depend on the add-on; `printHtml` and the CLI do not load it yet.

## Consequences

- @jsquash's WebP decoder sets `globalThis.ImageData` where it is missing, and each codec is set up once per
  process with the first module given.
- utif2 writes some diagnostics with `console.log` in browsers (never tag values unless in its debug mode).
- Converting costs a PNG encode per image; a JPEG inside a TIFF is decoded and re-encoded as PNG, not kept.
- `images.maxDpi` and colour options are still to do (PR.9c).
