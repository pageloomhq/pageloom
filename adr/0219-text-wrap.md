# 0219. Text wrap beside pictures

- Status: accepted (built while Akhil was away; for his review)
- Date: 2026-12-21

## Context

Text wrap is planned for after launch (docs/design/model.md). Reports, résumés and articles set a
picture at one side of the column with the text running beside it. Two kinds were weighed: a picture
in the page flow that the paragraphs after it wrap beside, and frames on a canvas that a text frame
flows around. The flow kind comes first; the canvas kind follows under its own ADR.

## Decision

- Model: an image block takes `wrap: { side: 'left' | 'right', gap?: points (default 8) }`. Sides are
  physical, as the picture stands on the page whatever the text's direction. `width` is required
  (refused with `render.unsupported` at `<id>.wrap` without it).
- Where: only blocks directly in a section's body, header or footer. Elsewhere (columns, cells,
  stacks, canvases) the picture is laid out as before.
- Layout: the picture is laid out at its width at its side. The paragraphs and headings after it
  that start above its bottom plus the gap wrap beside it; the first other block, a paragraph with a
  drop cap, or one with a word too wide for the narrowed lines ends the wrap and stands under the
  picture. The picture and those paragraphs form one group box that is not divided by a page break,
  so a picture never stands on another page than the lines beside it. A group taller than a page is
  not made: the blocks then stand one under another as without `wrap`.
- Text contract: `TextContent.beside = { height, width, side }`. The text service narrows each line
  whose top is less than `height` below the top of the paragraph by `width`, moving it on the left
  side. Narrower lines can make more lines, so it lays the paragraph out again with more lines
  narrowed until every line beside the picture is (at most 200 passes). The engine sets `beside` per
  block; plugins are unchanged.
- A picture with a caption does not wrap yet (the caption would wrap beside its own picture).
- Studio: a Wrap text choice for pictures in the flow (no wrap, picture on the left, on the right),
  which gives a picture without a width 150 points. Word export writes the picture with the text
  under it, with a warning.

## Consequences

- The lines beside a picture cannot be divided across pages; a long paragraph beside a small picture
  moves to the next page whole with it when the page has too little room left.
- A paragraph's lines are laid out more than once beside a picture; the layout cache keeps the
  result, as `beside` is part of the content key.
- Copying text keeps reading order: the picture, then the paragraphs.
