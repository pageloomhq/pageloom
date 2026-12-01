# 0020. Line height and shaping with mixed styles

- Status: accepted
- Date: 2026-12-01

## Context

Item 1.2 sets runs of different styles in one paragraph. The design said that a paragraph's line height comes
from its first font and the fonts its lines are set in, but nothing about sizes, nor what happens when a style
changes inside a ligature or between a letter and its mark.

## Decision

- Fonts count for the whole paragraph, sizes line by line. A line's height and baseline are those of the
  paragraph's first font and the fonts it is set in, at the largest size on that line. An empty line takes the
  size at its place. The paragraph's `lineHeight` multiplies each line.
- The paragraph's first font is that of its own style, not of its first run, so a plugin requests that style
  even when all its text is in others.
- Text is shaped apart only where direction, script, font, size or language change. A change of colour alone
  never changes glyph shapes.
- A cluster (a ligature, or a letter with its marks) takes the style of its first visible character. A mark
  that no font in that style's chain has, together with its letter, is set apart in its own style, as marks
  without a shared font already were.

## Consequences

- A paragraph of one size looks as before. One large word makes only its own line taller.
- Fallback fonts still give even lines, at the cost of some unused space on lines without them.
- Part of a ligature cannot have its own colour. Different size or font does end a ligature, as the letters
  are shaped apart.

## Alternatives considered

- **Each line from its own fonts and sizes:** tighter, but a fallback font on one line makes the lines uneven.
- **The tallest font and size on every line:** simple, but one large word spaces out the whole paragraph.
- **Breaking ligatures at a change of colour:** each letter keeps its colour, but colour then changes shapes.
