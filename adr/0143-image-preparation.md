# 0143. Image preparation before a render

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.8, part b (images design I2 and I3: payload images, the fetch cache, `maxDpi`, and
cleaning off the request path). The engine never fetches and never resamples (adr/0142), so every
image a render needs must be bytes before the render starts.

## Decision

- **Preparation stage** `prepareRender(template, records)` in the api, used by direct generation, the
  dry run with layout and bulk jobs. It returns the template, the records and the images to hand the
  render. Image sources:
  - `{ kind: 'asset' }` in the template and `"asset:<id>"` in bound data fields: the workspace's
    normalized file (RLS keeps other workspaces out: `image.not_found`);
  - `{ kind: 'url' }` in the template ("keep it linked") and `https://` links in bound data fields:
    fetched through `safeFetch` (15 MB, 10 s, 3 checked redirects), then cleaned;
  - `data:image/...;base64,` in bound data fields (5 MB decoded): cleaned.
  Fetched and inline images get an ID for this render only, `p-` and 32 hex digits of the SHA-256 of
  the source, and the value in the record is replaced by that ID. At most 500 distinct images.
- **Failures** are 422 `IMAGE_REJECTED` with the section 5.1 code and the data path (for example
  `records[1].photo`), raised before credits are charged. In a bulk job the job fails with
  `{ code: 'IMAGE_REJECTED', reason, path }` and the reservation is refunded as for any failed job.
- **Fetch cache:** fetched files up to 2 MB are kept in the temenos cache per workspace for 24 hours
  with their `ETag` and `Last-Modified`; a later fetch sends `If-None-Match` / `If-Modified-Since` and a
  304 reuses the cached bytes. `safeFetch` no longer treats 304 as a redirect.
- **`maxDpi`:** the widest an image block can be placed is the section's body width (paper less side
  margins) or a page item's frame width; the pixel cap is `width / 72 * maxDpi`. A larger image is
  resampled down (never up) and `maxDpi` is removed from the template handed to the engine. Resampled
  copies are kept in a small in-process cache (64 entries) by checksum and width.
- **Cleaning off the request path:** `cleanInThread` runs `cleanImage` in a worker thread with a
  10 second limit and a 1,024 MB heap cap (`resourceLimits`); a thread that runs out of time or memory
  is ended and the image is `image.too_large`. Uploads and imports use it too.

## Consequences

- One more step before each render; renders without images skip it after the template scan.
- ICC conversion, SVG and HEIC stay out of scope (adr/0142). Fonts are 3.8c.
