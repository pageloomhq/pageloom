# 0042. Horizontal rule, and where shapes get their size

- Status: accepted
- Date: 2026-12-05

## Context

The model gives `horizontalRule` no properties, and gives `shape` no width or height. In a canvas an item has a
frame; in ordinary flow nothing says how large a shape is.

## Decision

- A horizontal rule is as wide as what holds it and 0.75 pt thick, in the `color` of its style, otherwise black,
  with 4 pt above and below unless the style gives `spaceBefore` or `spaceAfter`. It is never divided.
- It asks for no width, so an `auto` column is sized by what stands with it.
- Shapes take their size from a canvas frame and are built with the canvas. The model gains no size for them.

## Consequences

- A thicker or dashed rule is a stack with a border, or later a shape in a canvas.
- A shape in ordinary flow is not supported.
