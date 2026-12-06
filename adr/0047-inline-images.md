# 0047. Pictures in a line of text

- Status: accepted
- Date: 2026-12-06

## Context

The model has an `image` run with a `height`. A picture must break, justify and read in order like any
character, in a text engine whose shaping, cutting and re-shaping of runs is delicate (adr/0016 to adr/0031).

## Decision

- A picture is one placeholder character, `U+FFFC`, in a span of its own whose glyph is a blank of the picture's
  width. Everything that works on characters then holds: line breaking, bidi order, cutting at line ends,
  justification (it is not a space) and widths. The span's font is taken to cover it, so no font needs the character.
- Width is `height` times the picture's shape, in points. Shrinking text to fit a box shrinks pictures by the same
  share. A picture wider than the line is an error, not shrunk.
- A line may end on either side of a picture, as at an ideograph, and never inside.
- Its bottom is on the baseline. A line takes the room above that it needs, like raised text; the line below is
  unchanged. The picture has no spacing, underline or link of its own.
- It is not drawn as a glyph: lines carry `images`, positioned like glyph runs, which the engine draws as `image`
  commands. A line therefore holds no glyph run for it, and text copied from the PDF has nothing for it.
- Plugins turn an image run into a text run with `image` through the shared `textContent`, which reads the
  picture's shape from the loaded image, and ask for it in `textRequests`. At most 200 pictures to a paragraph.
  The engine resolves a bound source per copy, like any run.

- Nothing joins a picture's character: invisible characters and marks beside it keep their own zero width. Breaks
  around it are those Unicode gives an ideograph, so a line does not start with closing punctuation.
- It counts as a glyph in the limits of what repeats on every page, and as one character in the document's text
  limit.

## Consequences

- An underline, a strike or a link stops where a picture stands and goes on after it, because an `image` run has
  no marks. A clickable picture in a line needs a model change.

- Documents without pictures run the same code as before; the goldens are unchanged.
- A picture's `alt` text and tagging wait for the structure tree (item 1.8).
- Hyphenation and tabs next to pictures are the text engine's own and are not tested beyond what the cases here show.
