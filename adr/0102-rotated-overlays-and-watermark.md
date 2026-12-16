# 0102. Turned underlay and overlay items; the print watermark

- Status: accepted
- Date: 2026-12-15

## Context

PR.7b: print's `watermark` (text, opacity, angle, first or all pages) was refused as not supported. A
watermark is turned text, and the engine refused `frame.rotation` everywhere because the PDF writer and the
canvas did not draw the display list's `transform` command.

## Decision

- The PDF writer draws `transform` (the list's matrix, y downwards, written as `F·M·F` in page space) and the
  canvas applies it. The writer refuses a matrix that cannot be inverted, and a link or anchor under a
  transform, since both are placed in page space.
- Underlay and overlay items may set `frame.rotation` (−360 to 360 degrees, clockwise as read): the box is
  turned about the frame's centre (`LayoutBox.rotation`). The draw walker leaves out links and anchors inside
  a turned box. Matrix entries are rounded to six decimals so every runtime writes the same bytes. A canvas
  block in the body still refuses rotation.
- Print's watermark is a bold grey paragraph in a stack at the watermark's opacity, in every section's
  underlay (behind the text, which stays readable), across 70% of the page's diagonal, sized from the text's
  length (12 to 144 pt), turned by `angle` (default −45). `pages: 'first'` keeps it to the first page.
  `watermark.image` still warns as not supported.

## Consequences

- Watermarks behind opaque backgrounds (table fills) are hidden there.
- Golden `print-watermark` uses opacity 0.45: fainter text lets the canvas check's self-test pass unnoticed.
