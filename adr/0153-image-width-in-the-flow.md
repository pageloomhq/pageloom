# 0153. Image width in the flow

- Status: accepted
- Date: 2026-12-19

## Context

The rich text editor resizes pictures in the text with handles (`docs/specs/rich-text-editor.md`,
section 8, milestone E4). An image block in the flow is shown at its own size (pixels at 96 per inch),
shrunk to the column and the page. Nothing in the model said how wide a person wants it.

## Decision

- The image block gets an optional `width` in points (a positive number). In the flow the picture is
  shown that wide, keeping its proportions, and is still never wider than the column or taller than
  the room on the page. Without `width` it is shown as before, at its own size.
- In a frame (a canvas item or a cell with a fixed height) the frame decides, as before: `width` is
  not used there.
- The image plugin goes to version 2 with a `migrate` from version 1 that keeps the block as it is: a
  version 1 block has no `width`, and lays out exactly as before. The golden suite stays
  byte-identical.
- The studio's handles change `width` with `updateBlock`, one undo step per drag.

- The studio's preview shows pictures: its engine worker fetches each asset's file from the workspace
  on first use, decodes it for the canvas, and shows a grey stand-in for one it cannot fetch. The
  engine exports `forPreview` (from the PDF writer) so that hosts decode a file as the PDF shows it.

## Consequences

- A picture can be shown larger than its own size. This scales the drawing only: the embedded file
  is never resampled up (images.md, "Never upsample").
- Templates that use `width` need image plugin version 2 (`requires`).
