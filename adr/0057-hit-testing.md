# 0057. Hit testing and caret geometry

- Status: accepted
- Date: 2026-12-06

## Context

Item 1.12 (editor milestone E0) gives the editor what it needs to turn a click into a text position and a text
position into a caret or selection, in mixed left-to-right and right-to-left lines. The glyph runs of a line
have glyph x positions and cluster offsets, but cluster offsets count from the start of the run's text, and that
text is the paragraph as shaped, in which runs of spaces are one. They do not lead back to the box's own text, and
a run has no right edge.

## Decision

- **Layout data:** a `LineBox` has an optional `map: { origin, runs, ends }`. `origin` (a `Uint32Array`, shared by the
  lines of one paragraph part) gives for each character of the shaped text, and then its end, the offset in the
  box's text. `runs[i]` is the index in `origin` where run `i` starts (-1 for a hyphen added at a line's end) and
  `ends[i]` the x of its right edge. It is layout data only: no display list or PDF changes.
- **Module:** `createTextIndex(pages)` in `@pageloom/engine` gives `hitTest(page, x, y)`, `caretRects(position)`
  and `selectionRects(from, to)`. It only reads layout.
- **Positions** are `{ boxId, offset }`, the box's `id` (a block's, or a block's with a suffix for a generated box such
  as a table cell) and a UTF-16 offset in the box's text, at a grapheme cluster boundary. Converting to and from the
  model's grapheme counts is the commands layer's job (`packages/core`).
- **Stops:** a caret stands at the edges of each grapheme cluster. A cluster that shaping made into one glyph (a
  ligature) is divided evenly between its graphemes. Where text changes direction, an offset has two stops, one at
  each side, and `caretRects` returns both.
- **Hit test:** the nearest line to the point (by distance above or below it, then beside it), then the nearest stop
  by x. In right-to-left text this follows the drawing, so the offset falls as x rises.
- **Selection** is logical and returns one rectangle for each visually contiguous stretch.
- **Gaps:** an offset in the space a line wrap removed belongs to the end of the line before.

## Consequences

- Plugins that make lines without the text service have no `map`; their lines are skipped by hit testing.
- A picture set in a line is not a stop of its own; a click on it finds the nearest text.
- Boxes of a block split across pages are expected to keep offsets in the whole text. This is not yet tested, because no
  splitting block exists (paragraph splitting is 2.2).
- Each laid-out line holds two small arrays and a shared origin table: not measured.
