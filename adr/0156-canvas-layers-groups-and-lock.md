# 0156. Canvas layers, groups and locked items

- Status: accepted
- Date: 2026-12-19

## Context

Build item 4.5 asks for layers, groups and locking in design mode (`docs/design/editor.md`, "Design
mode"). The model had no z-order field, no group type and no lock: the design names the tools, not how a
template keeps them.

## Decision

- **Layers are the order of a canvas's items.** Later items are drawn on top, as the engine already
  draws them. No `zIndex`. Core `reorderCanvasItem` moves an item to the front, the back, or one step.
- **A group is a canvas of fixed height standing on a canvas.** Its frame bounds the grouped items, whose
  frames become relative to it. The engine already lays this out (a canvas is a block like any other),
  so output does not change when items are grouped. Core `groupCanvasItems` puts the group at the layer
  of the topmost grouped item, keeping the items' order inside it; `ungroupCanvasItems` puts them back at
  the group's layer with page-relative frames. Rotated items are not grouped (their frames would need a
  rotation about the group).
- **`locked?: boolean` on canvas and page items**, beside `pushDown`. It is a studio setting: the engine
  ignores it. A locked item is not picked, moved, resized, nudged or aligned on the page; it is still
  selected from the outline, where it is unlocked. Moves keep it. Core `setCanvasItem` sets `locked` and
  `pushDown` (off removes them). Not in `meta`, which belongs to the template's author.

## Consequences

- The published JSON Schema gains `locked` on canvas and page items; existing templates are unchanged.
- In the studio, a group is picked and moved as one item; its items are edited after ungrouping.
- A group's height is fixed: content in it that grows ends below it and is reported, as on any canvas.
