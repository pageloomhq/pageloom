# 0096. Print images: data URLs and the caller's fetch

- Status: accepted
- Date: 2026-12-15

## Context

PR.5c: print could only show `asset:<name>` images from `resources.images`. The spec (section 5) also asks
for data URLs and http(s) images through `resources.fetch`, the only way remote resources load. The HTML
reader is synchronous; `fetch` is not.

## Decision

- Print gives the HTML reader an `images` lookup. Base64 data URLs are decoded in print (`atob`, no
  RegExp) and become assets `data-N`; http(s) sources, relative ones resolved against `baseUrl`, become
  `url-N`. IDs skip names `resources.images` already uses; each source and each URL is read once.
- Remote images load between two passes: the first lists the URLs, print fetches them one at a time in
  document order (same requests every run), and the second pass uses the bytes. No remote image, one pass.
- Only PNG and JPEG bytes are taken (checked by signature). Other formats warn `resource.image_unsupported`;
  failed or missing fetches warn `resource.image_missing`. With `limits.strictResources` both fail the print.
- Limits: 50 MB per image, 500 remote images per print. `file:` and other schemes are never fetched.

## Consequences

- The HTML is parsed twice when it has remote images. `timeoutMs` does not yet bound fetching.
- Missing images are left out rather than drawn as placeholder boxes. SVG, CSS `background-image: url()`,
  `<picture>` and the decoders add-on come later. The Noto fallback add-on is PR.5d.
