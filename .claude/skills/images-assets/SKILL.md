---
name: images-assets
description: Images and assets: uploads, payload images, safe URL fetching (SSRF), cleaning, embedding in PDFs, export.
---

# Images and assets

Source of truth: `docs/design/images.md`, details in `docs/specs/images-assets-design.md`.

## Non-negotiable rules

- **PDFs are self-contained.** Every image is downloaded and embedded at generation time; never emit a PDF
  that references a remote image.
- **The engine stays portable.** `packages/engine` and `packages/pdf` only parse JPEG headers and decode
  PNG with fflate. Format conversion, resampling and fetching happen in `apps/api` and `apps/worker`.
- **Detect type from bytes**, never from file names or declared content types.
- **Enforce limits before full decoding**, including the 50-megapixel cap (decompression bombs).
- **Always strip metadata** (EXIF incl. GPS, XMP, IPTC) after applying orientation.
- **Normalize to JPEG, PNG or sanitized SVG**; lossless or transparent sources become PNG, lossy ones JPEG
  quality 92; colour converted to sRGB.
- **JPEG is embedded as-is** (DCTDecode). PNG transparency becomes an `/SMask`. SVG becomes vector paths,
  never pixels.
- **One XObject per image per PDF**, however many pages use it.
- **Never upsample.** `maxDpi` only ever reduces resolution.
- **SSRF protection is mandatory for every fetch:** HTTPS by default; resolve DNS and block loopback,
  private, link-local (including 169.254.169.254), CGNAT, multicast and IPv6 equivalents; connect to the
  checked IP; re-check every redirect (max 3); 3 s connect and 10 s total timeouts; streamed size cap;
  no cookies or credentials. Write SSRF tests before fetcher code.
- **Image failures are validation errors** with a path and one of the error codes in section 5.1; they are
  never billed.
- **Never log image bytes or base64 data.** Asset changes write audit events.
- **Dedupe by SHA-256 of the normalized file per workspace**; hard delete only when no template version
  references the asset.

## Tests expected with every change

Run the image corpus, SVG sanitizer and SSRF suites; add golden PDFs for any embedding change; never
approve golden snapshots yourself.
