# 0227. Vertical text in canvas frames

- Status: accepted
- Date: 2026-12-21

## Context

Japanese, Chinese and Korean are often set vertically: columns read top to bottom, right to left,
with Han, kana and Hangul upright and Latin words and digits on their side. Certificates, menus,
covers and posters use it inside designed layouts. The model listed vertical text for after launch.

## Decision

- Model: a canvas item takes `writingMode: 'vertical-rl'`. It holds a paragraph or heading. Not on
  underlays or overlays, and not with linked frames (adr/0225) in either direction. The
  `setCanvasItem` command takes `vertical: boolean` with the same checks.
- Layout, in the canvas plugin only: the paragraph is set across at the frame's height, as wide as
  the frame is high, and its box turned a quarter clockwise into the frame, so its first line is the
  rightmost column. No engine contract changes: the turned box is a `rotation` (as underlay frames
  have).
- Upright characters: each cluster whose first character is upright (Han, kana, Hangul, CJK
  symbols, full-width forms, emoji: Unicode Vertical_Orientation U and Tu, by ranges) moves to a box
  of its own turned back a quarter about the middle of its square (taken as 0.38 of the size above
  the baseline), so it stands upright where it was. Brackets, the long vowel mark and the wave dash
  stay on their side, as their vertical forms are turned ones. The comma and full stop (、。，．)
  move to the upper right of their square.
- Text that needs more columns than the frame is wide is refused (render.block_too_tall); a
  vertical frame never grows or pushes items down.
- Studio: "Vertical text (columns from the right)" in a canvas item's settings.

## Consequences

- No OpenType `vert`/`vrt2` substitution and no vertical metrics (`vmtx`): upright characters
  advance by their width across, which is right for full-width characters and close for others.
  Proportional kana and fonts whose vertical forms differ in shape are not handled.
- No tate-chu-yoko (two digits set across in one square), no vertical-lr (Mongolian), no vertical
  text in the page flow, and no ruby beside vertical text.
- Underlines and highlights turn with the text, so an underline stands at the left of its column.
- Links in vertical text are not clickable (the PDF places link areas in page space), and the
  editor cannot place a caret in it yet.
- Word export writes the paragraph across, with the canvas warning it already gives.
