# Images and assets · Design

> **Note:** written before template model v2. Where this spec mentions elements, frames or `pages[].elements`, read them as v2 blocks and sections (`docs/design/model.md`). Files in `docs/design/` win on any conflict.

Status: proposed · Related: `docs/design/` (Database schema, Rendering engine, Security), `docs/feature-backlog.md` (item 10, page images)

How Pageloom accepts, cleans, stores, embeds and exports images. The guiding rule: **a generated PDF is
self-contained**. Every image is downloaded and embedded at generation time; a PDF never loads anything
from the internet when it is opened.

---

## 1. Goals and scope

- Accept images from uploads, API payloads (asset reference, inline data, HTTPS URL) and editor paste.
- Clean every image once: verify it, fix orientation, remove private metadata, normalize the format.
- Store each file once per workspace, deduplicated by content.
- Embed images into PDFs with no quality loss by default, each image once per document, with optional
  resolution capping to keep files small.
- Keep the engine portable: format conversion and resampling happen in the API and workers, never in
  `packages/engine` or `packages/pdf`.
- Fetch remote images safely, so Pageloom can never be used to reach private networks.

Out of scope: image editing (crop tools, filters), animated images (only the first frame of a GIF is
used), and video.

---

## 2. Where images come from

| Source | Example | Stored as | Freshness |
|---|---|---|---|
| Uploaded asset | Logo, signature, background artwork | `asset` row + object storage | Fixed until replaced |
| Payload: asset reference | `"photo": "asset:ast_8f2k…"` | Existing asset | Fixed |
| Payload: inline data | `"photo": "data:image/jpeg;base64,…"` | Temporary, per generation | Single use |
| Payload: HTTPS URL | `"photo": "https://cdn.example.com/p/123.jpg"` | Fetch cache | Fetched at generation time |
| Template image with a URL | Pasted link, "keep it linked" | URL in element props + fetch cache | Latest version per generation |
| Generated graphics | QR codes, barcodes, charts, formulas | Not images: vector paths | Always sharp |

**Editor paste of an image link** offers two choices:

- **Save a copy** (default): the image is imported once as an asset; the template never depends on the
  original website again.
- **Keep it linked:** the template stores the URL and fetches it on every generation, for images that
  should update (a product photo managed elsewhere).

A pasted **web page** link (not an image) inside text stays text and becomes a clickable PDF link.

---

## 3. Data model

### 3.1 `asset` table (extends the Database schema in `docs/design/`)

| Column | Notes |
|---|---|
| `id`, `organization_id` | UUIDv7; workspace isolation via row-level security |
| `kind` | `image`, `font`, `pdf` |
| `checksum` | SHA-256 of the **normalized** file; unique per workspace (deduplication) |
| `original_key`, `normalized_key`, `thumb_key` | Object storage keys |
| `mime`, `width`, `height`, `has_alpha`, `bytes` | From the normalized file |
| `source` | `upload`, `url-import`, `payload` |
| `source_url` | For URL imports; never shown to other workspaces |
| `created_by`, `created_at`, `deleted_at` | Soft delete; hard delete only when no template version references it |

Storage keys: `org/{orgId}/assets/{sha256}/original`, `…/normalized.{jpg|png|svg}`, `…/thumb.webp`.

### 3.2 Image element props

```ts
// packages/plugins/src/image/schema.ts
{
  source:
    | { kind: 'asset'; assetId: string }
    | { kind: 'url'; url: string }          // "keep it linked"
    | { kind: 'binding' },                   // value comes from the element's data binding
  fit: 'contain' | 'cover' | 'stretch' | 'none',
  align: { x: 'start' | 'center' | 'end'; y: 'start' | 'center' | 'end' },
  opacity: number,                            // 0 to 1
  cornerRadius: number,                       // points
  maxDpi?: number,                            // e.g. 150 for screen, 300 for print; omitted = no cap
  altText?: string                            // used for tagged PDFs
}
```

A bound image accepts any of the payload forms in section 2.

---

## 4. Ingestion pipeline

Every image, whatever its source, passes through the same pipeline in `apps/api` (uploads, URL imports)
or `apps/worker` (payload images), implemented once in a shared module.

1. **Detect the real type** from the file's first bytes (magic numbers); ignore file names and declared
   content types.
2. **Enforce limits** (section 4.1) before decoding fully, including a pixel cap that stops
   decompression bombs.
3. **Apply orientation** from EXIF so photos are upright.
4. **Strip metadata:** EXIF (including GPS), XMP, IPTC, comments. ICC colour profiles are used for
   conversion, then removed.
5. **Normalize:**
   - JPEG (baseline or progressive, RGB or greyscale) stays JPEG; metadata is removed without
     re-encoding the image data.
   - PNG stays PNG; 16-bit is reduced to 8-bit; interlacing removed.
   - CMYK JPEG, WebP, AVIF, HEIC, TIFF, BMP and GIF (first frame) are converted: to **PNG** if the source
     is lossless or has transparency, otherwise to **JPEG at quality 92**.
   - All colour is converted to sRGB.
6. **Sanitize SVG:** remove scripts, event handlers, external references (`href` to URLs, `@import`),
   `foreignObject` and embedded raster data over the size limit; keep as SVG for vector embedding.
7. **Hash and deduplicate:** SHA-256 of the normalized file; if the workspace already has it, reuse the
   existing asset.
8. **Store** original, normalized and a 256 px WebP thumbnail; write the `asset` row and an audit event.

**Library:** the pipeline uses a native image library in the apps (sharp, based on libvips) if a Phase 3
spike confirms it runs reliably under Bun; otherwise WebAssembly codecs. Record the choice in an ADR.
The engine itself only parses JPEG headers and decodes PNG with fflate.

### 4.1 Limits

| Limit | Value |
|---|---|
| Upload size | 20 MB |
| Inline (base64) payload image | 5 MB decoded |
| URL download | 15 MB, streamed and cut off at the limit |
| Pixels | 50 megapixels; longest side 16,384 px |
| SVG | 2 MB, nesting depth 64, no external references |
| Images per generated PDF | 500 distinct images |
| Processing time | 10 s per image, in a worker with a memory cap |

Limits are entitlements, so enterprise plans can raise them.

---

## 5. Fetching images from URLs

Remote fetching is the main security risk, because a URL can point at internal systems (server-side
request forgery). Rules:

- **HTTPS only** by default; plain HTTP can be allowed per workspace.
- **Resolve DNS first and block private destinations:** loopback, private ranges (10/8, 172.16/12,
  192.168/16), link-local (169.254/16, including cloud metadata 169.254.169.254), carrier-grade NAT,
  multicast, and their IPv6 equivalents. Connect to the checked IP, not the name, so DNS changes between
  check and connect cannot bypass the rule.
- **Redirects:** at most 3, each target checked again.
- **Timeouts:** 3 s to connect, 10 s in total; streamed size cap.
- **Content check:** the downloaded bytes must be an image by magic number; a web page gives the error
  "This link points to a web page, not an image file".
- **Identification:** a clear user agent (`pageloom-fetcher/1.0`) so site owners can see who fetches.
- **Allowlist option:** enterprise workspaces can restrict fetching to listed domains.
- **Caching:** by URL hash, honouring `ETag` and `Last-Modified`, kept up to 24 hours; "Save a copy"
  imports skip the cache and create an asset.
- **No credentials:** we never send cookies or auth headers; private images must use signed URLs.

### 5.1 Errors (validation errors, never billed)

| Code | Example message |
|---|---|
| `image_not_found` | `items[2].photo: image could not be downloaded (404)` |
| `image_timeout` | `logo: the image server did not respond within 10 seconds` |
| `image_too_large` | `photo: image is 22 MB; the limit is 15 MB` |
| `not_an_image` | `photo: this link points to a web page, not an image file` |
| `image_blocked` | `photo: links to private or internal addresses are not allowed` |
| `image_unsupported` | `photo: this file type is not supported` |
| `image_corrupt` | `photo: the image file is damaged and could not be read` |

---

## 6. Embedding images in the PDF

Before the engine runs, the worker **prepares** every image: it resolves each source to a normalized file
and, if the element has `maxDpi`, a resampled variant. Prepared variants are cached by
`(checksum, target width, target height)`. The engine receives bytes only.

- **JPEG:** embedded as-is with `DCTDecode`, so no quality loss and almost no CPU.
- **PNG:** decoded with fflate, colour data re-compressed with `FlateDecode`; transparency becomes a
  separate soft mask (`/SMask`).
- **SVG:** converted to vector paths and drawn into the display list; never rasterized.
- **Deduplication:** each image becomes one image XObject per PDF, referenced on every page that uses it.
- **Resolution cap:** effective DPI = pixel width ÷ placed width in inches. If it exceeds `maxDpi`, the
  prepared variant is resampled down (high-quality filter). Never upsample.
- **Fit and crop:** contain, cover, stretch and none are computed in layout; cropping uses a clipping
  path, never pixel edits. Rotation comes from the element frame; rounded corners use a clip path;
  opacity uses an `ExtGState`.
- **Canvas preview:** the browser draws the same prepared variant with `createImageBitmap`, so preview
  and PDF match.
- **Tagged PDFs:** each image is a `Figure` with `altText`, or marked as decorative.
- **PDF/A:** use PDF/A-2b or later (allows transparency) with an sRGB output intent.

---

## 7. Exporting images

| Export | How |
|---|---|
| Asset download | `GET /v1/assets/:id/content?variant=original|normalized|thumb` |
| Template bundle | `GET /v1/templates/:id/export` returns a zip: `manifest.json`, `template.json`, `assets/{sha256}.{ext}`; `POST /v1/templates/import` restores it in another workspace or a self-hosted install, re-checking every asset |
| Page images | PNG or JPEG of generated pages for previews and emails (backlog item 10) |

---

## 8. API summary

| Method and path | Purpose |
|---|---|
| `POST /v1/assets` | Upload (multipart) or import from a URL (`{ "url": "…" }`) |
| `GET /v1/assets` | List with search, kind filter and cursor pagination |
| `GET /v1/assets/:id` | Metadata |
| `GET /v1/assets/:id/content` | File download by variant |
| `DELETE /v1/assets/:id` | Soft delete; refused with a clear error while a published template uses it |

All asset changes write audit events. Image bytes are never written to logs.

---

## 9. Security, privacy and legal

- Images are decoded only in worker processes with memory and time limits, never in the API's main
  request path for large files.
- Metadata stripping is always on, so photos never leak location or device data into PDFs.
- SVG is sanitized before storage and again before embedding.
- The terms of service state that customers must have the rights to images they upload or link.
- Self-hosted installs use the same pipeline; URL fetching can be disabled entirely for air-gapped sites.

---

## 10. Testing

| Kind | What |
|---|---|
| Image corpus | Baseline and progressive JPEG, CMYK JPEG, EXIF-rotated photos, 16-bit, palette and interlaced PNG, PNG with transparency, WebP (lossy and lossless), AVIF, HEIC, GIF, TIFF, malformed files, a decompression bomb |
| Pipeline | Each corpus file normalizes as expected; metadata is gone; orientation is correct; dedupe returns the same asset |
| SVG sanitizer | Scripts, event handlers, external `href`, `foreignObject` and huge embedded data are removed |
| SSRF | `localhost`, `127.0.0.1`, `169.254.169.254`, private ranges, IPv6 loopback, a redirect to a private address and a DNS name that resolves privately are all blocked |
| Fetch limits | Timeouts, oversized streams cut off, web pages rejected as `not_an_image` |
| Golden PDFs | Each format and fit mode, transparency over a coloured background, a logo repeated on 50 pages embedded once, a `maxDpi` cap reducing file size |
| Canvas equals PDF | Same images on both backends |

---

## 11. Milestones and Claude Code prompts

| Milestone | Phase | Deliverable |
|---|---|---|
| I0 | 1 (Step 11) | Engine embedding: JPEG passthrough, PNG with soft mask, SVG paths, fit modes, dedupe per PDF |
| I1 | 3 | Ingestion pipeline, `asset` table, storage, thumbnails, upload API |
| I2 | 3 | Safe URL fetching, payload image forms, error codes, cache |
| I3 | 3 | Preparation stage in workers, `maxDpi` resampling, variant cache |
| I4 | 4 | Editor asset library, paste with Save a copy / Keep it linked |
| I5 | 5 | Template bundles (export and import), page image export |

**I0 · Engine embedding**

```text
Use the build-step, images-assets and pdf-engine skills. Read section 6 of
docs/images-assets-design.md. In packages/pdf and packages/engine implement JPEG passthrough
(DCTDecode), PNG decoding with fflate and soft masks, SVG to vector paths, fit modes with clipping,
opacity, rounded corners, and one XObject per image per document. Add golden tests for each format and
fit mode. No image libraries in the engine. Plan first.
```

**I1 · Ingestion and storage**

```text
Use the build-step, images-assets and api-backend skills. Read sections 3, 4 and 8 of
docs/images-assets-design.md. First run a spike: does sharp work reliably under Bun for every format in
the corpus? Report back and write an ADR before building. Then implement the shared ingestion pipeline,
the asset table changes with drizzle-kit, storage keys, thumbnails, dedupe and the assets API. Plan first.
```

**I2 · Safe URL fetching**

```text
Use the build-step, images-assets and api-backend skills. Read section 5 of
docs/images-assets-design.md. Implement the fetcher with DNS-checked connections, redirect checks,
timeouts, streamed size limits, content sniffing, caching and the error codes in 5.1, plus the three
payload image forms. Write the SSRF tests in section 10 first. Plan first.
```

**I3 · Preparation and resampling**

```text
Use the build-step, images-assets and pdf-engine skills. Read section 6. Add the worker preparation stage
that resolves image sources, applies maxDpi resampling (never upsampling) and caches variants, so the
engine receives bytes only. Golden test that a capped photo produces a smaller PDF. Plan first.
```

I4 and I5 follow the same pattern in Phases 4 and 5.

---

## 12. Decisions and risks

| Item | Notes |
|---|---|
| Native library under Bun | sharp needs a spike in I1; WebAssembly codecs are the fallback |
| SSRF | Highest-risk area; tests are written before the fetcher and run on every change |
| Live-linked images | Customers may expect PDFs to update later; the editor explains that PDFs are frozen at generation |
| CMYK printing | Converting to sRGB is right for screens; print-ready CMYK output is a later feature (backlog 12) |
| Storage cost | Dedupe and thumbnails keep it low; orphaned assets are reported, never auto-deleted |
