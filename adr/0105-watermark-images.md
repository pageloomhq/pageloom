# 0105. Watermark pictures

- Status: accepted
- Date: 2026-12-16

## Context

PR.7e: `watermark.image` was left out with `print.not_supported` (ADR 0102 built text only).

## Decision

- `watermark.image` is a source like an HTML image's: `asset:<name>` from `resources.images`, a base64 data
  URL, or an http(s) URL fetched through `resources.fetch` in the second pass. One that is missing warns
  `resource.image_missing` (fails when `limits.strictResources`), and the print goes on without it.
- The picture is an image block (`fit: 'contain'`, `opacity` from the option) in an underlay frame of 60% of
  the paper's width and height, centred, turned by `angle`, on all pages or the first section's first page.
  It is scaled to that room in proportion, up or down, so a small logo is drawn large.
- With both `text` and `image`, the picture is drawn first and the text over it.
- Golden `print-watermark-image` (A6, 45% opacity, -30°).

## Consequences

- A low-resolution picture looks soft when scaled up; callers choose the file.
- The frame turns with the picture, so a wide picture at an angle can reach past the paper's edge, which cuts it.
