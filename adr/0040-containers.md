# 0040. Containers

- Status: proposed
- Date: 2026-12-04

## Context

`stack`, `row` and `grid` hold blocks. The design says stacks divide between children; it does not say how a
divided box looks, or what a style or page-break setting means on or inside a container. adr/0010 keeps normal
flow in our own code and Taffy for rows and grids.

## Decision

- A stack is a plugin. The resolver looks inside it: `if`, `repeat` and components work there, and each block
  keeps its own data, ID and style.
- A stack divides between its children only. Each part has the whole padding, background and border. Borders are
  drawn just inside the box.
- Page-break settings on a block inside a container, and a style on the container, are `render.unsupported`
  rather than ignored.
- Images are built in item 1.7, not 1.5.

## Consequences

- A table or other block that can divide does not divide inside a stack: one taller than a page is an error
  (item 2.2).
- Blocks do not inherit a container's style.
