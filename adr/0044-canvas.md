# 0044. Canvas and push-down

- Status: accepted
- Date: 2026-12-05

## Context

A canvas places blocks by frames. The design says of push-down only that items are pushed below when one grows.
pdfme conversion marks items below growing content with `pushDown` (adr/0008).

## Decision

- Content taller than its frame grows downwards; shorter stays at the top. An empty or hidden item moves nothing.
- An item with `pushDown` moves down by the most, over the items whose frames end at or above its top, of what
  each has grown plus what it was pushed itself. Sideways position does not count. Others stay.
- Content ending below the canvas is an error, as is a canvas taller than a page. A canvas never divides.
- `height: "page"` is the room for content: the least of the section's first, even and other pages.
- Contract additions: `holdsChildren: 'items'` for containers whose children carry their blocks, each showing one
  block or none; and `LayoutContext.pageRoom`.
- At most 2,000 items. Rotation waits for transforms in the PDF writer.

## Consequences

- Items beside a growing item that are marked `pushDown` and stand lower move too, even if they never would
  overlap.
- A table on a canvas does not continue on a new page (adr/0008).
- Rotated pdfme templates convert but do not render yet.
- Not compared with pdfme's own layout.
