# 0155. Input methods, complex scripts and the bidi caret in the studio

- Status: accepted
- Date: 2026-12-19

## Context

Milestone E5 of the rich text editor (`docs/specs/rich-text-editor.md`, sections 5 and 6) asks for input
method composition shown inline, caret positions at grapheme-cluster edges in every script, arrows that
move as the line is drawn in mixed-direction text, and selections drawn as several rectangles. The
studio's caret stops came from its own reading of the glyph runs, which placed right-to-left letters at
the wrong edge (the engine draws right-to-left glyphs left to right, last letter first), and the first
letter typed in a script whose font was still loading failed the layout with "no font covers".

## Decision

- `@pageloom/engine` exports `lineSlices` and `lineStops` (and their `Slice` and `Stop` types) from its
  edit module. The studio's worker builds each line's caret places from them: one x per offset (the edge
  where its character begins), and for lines with right-to-left text the x range of each character
  (`spans`) and the second caret place where the direction changes (`alt`).
- Left and Right move visually on lines with right-to-left text, between grapheme-cluster edges only;
  at the line's visual edge they go on in reading order. Word moves stay in reading order. Where an offset
  has two places, the caret is drawn at the one the arrows brought it to, the other faintly.
- Selections on such lines are drawn per character, neighbours joined.
- Composition: text being composed is shown at the caret, underlined, and goes into the document at
  `compositionend` as one command. Composing over a selection deletes it first. Cut and paste wait while
  composing; the input method's own `beforeinput` types are left to it.
- When a layout fails while fonts it asked for are loading, the worker waits for them and lays out again,
  so the first Arabic or Hindi letter shows without an error.
- An empty paragraph takes no room in output. In the studio it is laid out with a zero-width space so
  that the caret has a line (offsets unchanged).

## Consequences

- Chinese, Japanese and Korean have no bundled font (adr/0016): composing works, but the text cannot be
  laid out until a workspace font covering it is added.
- Home and End go to the line's start and end in reading order.
- Whether an empty paragraph should print as a blank line is an open question for the owner.
