# 0142. Image assets: cleaning, storage and rendering

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.8, part a (images design I1, with the URL import of I2). The design asked for a spike
on sharp (libvips) under Bun, with WebAssembly codecs as the fallback. The owner chose to use the
decoders already approved and tested in `@pageloom/print-images` (adr/0108) and no native library.

## Decision

- **Pipeline** in `@pageloom/worker/assets` (`cleanImage`), used by the api for uploads and imports:
  1. type from the bytes (`sniff`); web pages are `not_an_image`; PDF, SVG and HEIC are
     `image_unsupported` for now;
  2. size checked from the header before pixels are made (50 megapixels, 16,384 px a side; jpeg-js
     also stops at 50 megapixels);
  3. JPEG: EXIF orientation applied; an upright RGB or grey JPEG keeps its scan data byte for byte
     with EXIF, XMP, IPTC, ICC and comments removed (JFIF and Adobe segments stay); a turned or CMYK
     JPEG is decoded (jpeg-js) and encoded again at quality 92 with jpeg-js's encoder, the approved
     jpeg-js 0.4.4 used for a second purpose;
  4. PNG: decoded with the pdf package's decoder (now exported) and written again as 8-bit RGBA
     without interlacing or ancillary chunks;
  5. WebP, AVIF, TIFF, BMP and GIF (first frame): the print-images decoders; lossy WebP and AVIF
     without transparency become JPEG quality 92, the rest PNG;
  6. a WebP thumbnail of at most 256 px (`@jsquash/webp` encoder, same approved package).
- **Not done here:** ICC colour conversion (profiles are dropped and colours read as sRGB; CMYK uses
  jpeg-js's plain conversion), SVG sanitizing and vector embedding, HEIC, 16-bit precision (PNG is
  reduced to 8 bits). Decoding runs in the api process within the size limits; moving it to the
  worker's threads comes with 3.8b.
- **Table `asset`** (workspace-owned, forced RLS): kind, name, SHA-256 of the normalized file (unique
  per workspace: the same file is the same asset, and a deleted one comes back), storage keys of the
  original, normalized file and thumbnail, type, size, alpha, source (`upload`, `url-import`) and URL,
  maker, soft delete. Files go to storage folder `assets` under random keys (temenos storage chooses
  keys), not `org/{id}/assets/{sha}`.
- **API** `/v1/workspaces/:w/assets`: `POST /` multipart upload (20 MB), `POST /import` with `{ url }`
  (the SSRF-safe fetcher, 15 MB, 10 s, at most 3 redirects each checked again: `safeFetch` gained
  `redirects`), list with name search and cursor, get, `/content?variant=normalized|original|thumb`,
  and `DELETE` (soft; 409 `ASSET_IN_USE` while any template version names it). Failures are 422
  `IMAGE_REJECTED` with the code of section 5.1 in `details.code`, never billed. Editors (and keys
  with `templates`) add and delete; members (and keys with `read`) list and download. Audited:
  `asset.uploaded`, `asset.imported`, `asset.deleted`.
- **Rendering:** before a generation, dry run or job, the api reads the normalized files of every
  `{ kind: 'asset', assetId }` in the template, in the workspace only (RLS), and hands them to the
  render as images (`RenderRequest.images`, sent once to each pool thread with the template).
  Deleted assets still render. An asset of another workspace is `image.not_found`.

## Consequences

- Payload images (`asset:`, data URLs, https in data), the fetch cache, `maxDpi` and the worker-side
  preparation stage are 3.8b; fonts are 3.8c.
