# Images and assets

PDFs are self-contained: every image and font embedded at generation time; nothing loads when opened. Full spec: `docs/specs/images-assets-design.md`.

- **Sources:** uploaded assets; payload as asset reference, base64 or HTTPS URL; editor paste with "Save a copy" (imported once) or "Keep it linked" (fetched each generation). QR, barcodes, charts and formulas are vectors.
- **Cleaning (API/worker, once per image):** detect type from bytes; size and pixel limits (decompression bombs); apply orientation, strip metadata (GPS); normalize (JPEG/PNG kept; others to PNG if lossless or transparent, else JPEG quality 92; sRGB); sanitize SVG; dedupe by hash per workspace; store original, normalized, thumbnail.
- **Safe fetching:** HTTPS by default; block private, internal, link-local and cloud-metadata addresses, connect to the checked IP, re-check every redirect (max 3); 3 s connect, 10 s total; streamed size cap; no credentials; failures are unbilled validation errors.
- **In the PDF:** JPEG as-is, PNG soft masks, SVG paths, one object per image per document, optional `maxDpi` downsampling (never upsampling), an optional `width` in points for a picture in the flow (adr/0153; it scales the drawing only), clipping for crop, opacity via graphics state, alt text tags.
- **Export:** asset download; template bundles with assets; PNG page output.
- **Engine boundary:** the engine only parses JPEG headers and decodes PNG; conversion, resampling and fetching live in apps.
