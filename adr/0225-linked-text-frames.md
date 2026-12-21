# 0225. Linked text frames

- Status: accepted
- Date: 2026-12-21

## Context

Designed layouts (magazines, brochures, newsletters) set one story across several frames on a
canvas: the text that one frame cannot hold continues in the next frame, at that frame's width.
The model listed linked text frames (`flowInto`) for after launch.

## Decision

- Model: a canvas item takes `flowInto: <block id>`, naming another item of the same canvas. The
  item holds a paragraph or heading; the item it names holds an empty paragraph, which stands for
  the frame only. Underlay and overlay items do not take it.
- Validation refuses (render.unsupported): a name that is not another item of the canvas, a target
  that is not an empty paragraph, a source that is not a paragraph or heading, two items flowing
  into one frame, and loops. The `setCanvasItem` command applies the same checks.
- Layout: the chain's first item lays its paragraph out in its frame. The lines below the frame's
  height are set again from the first line left out, at the next frame's width and height, and so
  on. The last frame holds the rest and may run on below, as any frame does. Frames the text does
  not reach are empty. Each frame keeps its own text wrap (adr/0220).
- Contracts: `TextContent.from` (UTF-16 offset into the runs' text) sets only the text from there
  on, without first-line indent, hanging indent, space before or drop cap; positions in lines keep
  the offsets of the whole text, so links, selection and the editor map stay right.
  `LayoutContext.layoutChildren` takes an optional `from` after `beside`.
- Studio: "Text that does not fit continues in" in a canvas item's settings, listing the frames
  the command allows.

## Consequences

- A frame is set once per frame in the chain, so a chain of n frames sets the text up to n times.
- Data that hides a frame ends the chain before it; the frame before holds the rest.
- Push-down growth of the last frame works as for any frame; earlier frames never grow.
- Word export writes the whole paragraph in the first frame (frames are not linked there).
