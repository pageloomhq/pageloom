# 0040. Containers

- Status: proposed
- Date: 2026-12-04

## Context

`stack`, `row` and `grid` hold blocks. The design says stacks divide between children; it does not say how a
divided box looks, or what a style or page-break setting means on or inside a container. adr/0010 keeps normal
flow in our own code and Taffy for rows and grids.

## Decision

- A stack is a plugin. A plugin says with `holdsChildren` that its `children` are blocks, which adds to the
  plugin contract. The resolver then looks inside it: `if`, `repeat` and components work there, and each block
  keeps its own data, ID and style.
- A child with no height adds no gap. A stack divides between its children only, where something with height
  stands on both sides. Each part has the whole padding, background and border. Borders are
  drawn just inside the box.
- Page-break settings on a block inside a container, and a style on the container, are `render.unsupported`
  rather than ignored.
- Images are built in item 1.7, not 1.5.

## Consequences

- A table, stack or other block that can divide does not divide inside a stack: one taller than a page is an
  error. Splitting inside a child needs the engine to call that child's splitter (item 2.2).
- Dividing copies the rest of a stack, as for tables: a very wide one takes time with the square of its
  children over its pages (2.4, 2.7).
- Blocks do not inherit a container's style.
