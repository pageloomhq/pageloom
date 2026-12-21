# 0220. Text wrap around canvas frames

- Status: accepted
- Date: 2026-12-21

## Context

ADR 0219 wraps paragraphs in the page flow beside a picture. Designed layouts (flyers, certificates,
covers) place text and pictures in frames on a canvas, where a text frame should flow around a
picture or shape that overlaps it, above, beside and below.

## Decision

- Model: a canvas item takes `textWrap: { gap?: points (default 8) }`. Text in other items of the
  same canvas whose frames overlap its frame (grown by the gap) wraps around it. Underlay and overlay
  items do not take it (their type omits it; the `setCanvasItem` command refuses it there).
- Only paragraphs and headings that are canvas items themselves wrap. A stack or other container in
  a frame is laid out as before.
- The wrapping item stands at the side where its centre is; the text's lines that reach into the
  band from its top to its bottom (both with the gap) are narrowed by how far it reaches into the
  frame. One item per text frame: the first marked item in layer order that overlaps it. An item
  that leaves the text no room is not wrapped around.
- Contracts: `TextBeside` gains `top` (default 0), so the band need not start at the top of the
  text; the text service narrows a run of lines (`hang.from` in the paragraph setter) and widens the
  run until every line reaching into the band is in it. `LayoutContext.layoutChildren` takes an
  optional `beside` for the blocks it lays out.
- Text in a frame can wrap only when it is at the top of its frame and not shrunk to fit; otherwise
  the text service refuses it.
- Studio: "Wrap text in other frames around it" beside the item's lock and push-down settings.

## Consequences

- Frames moved by push-down keep the bands worked out from the frames as written.
- Text around two items at once, or with an item in the middle of the frame (text on both sides),
  is not supported yet.
