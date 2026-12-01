# 0021. Letter spacing, justification, indents and paragraph spacing

- Status: accepted
- Date: 2026-12-01

## Context

Item 1.2 sets letter spacing, justified text, indents and paragraph spacing. Model v2 has all of them, but the
design only names them, and `ResolvedStyle` did not carry indents or paragraph spacing (adr/0012).

## Decision

`ResolvedStyle` gains optional `spaceBefore`, `spaceAfter` and `indent`, and the text service applies them.

- **Justification** widens only U+0020 and U+00A0, never narrows them, and never a space drawn at either end of
  a line, which with mixed directions may come from the middle of its text. The last line, a line before a forced
  break and a line without such a space stay at the start side. There is no kashida and no spacing between CJK
  characters.
- **Letter spacing** is added beside each cluster, on the side where the paragraph's lines end, except for the
  cluster at that end of a line. It is part of the glyph advances, so measuring and placing use one number.
  Spaced text has no optional ligatures (`liga`, `clig`, `dlig`, `hlig`). Joined scripts, such as Arabic and
  Syriac, take no spacing, nor do the digits and punctuation set as part of their words. Spacing below minus a
  quarter of the font size is an error.
- **Indents** `start` and `end` apply to every line; `start` is the right side of right-to-left text. `firstLine`
  moves only the paragraph's first line, not a line after a forced break. `hanging`, as in word processors,
  starts the first line that far before the others. Both at once, or a line outside the box, is an error.
  An empty first line has no indent to measure.
  The widths a paragraph measures include its indents.
- **Paragraph spacing** is part of the paragraph's box. The space after one paragraph and before the next add up.

## Consequences

- A plugin gets all of this from the text service. A named style with spacing or indents, used as a block's
  style, applies them to every piece of text that block sets, such as each cell of a table.
- Space before a paragraph also shows at the top of a page. Leaving it out there needs the paginator to know of
  it, a change to the layout contract (item 2.2).
- Some PDF readers may copy widely spaced text with extra spaces.
- Justified text in scripts without spaces stays ragged until it gets its own rule.

## Alternatives considered

- **Rejecting spaced Arabic:** one spaced style would fail every document with an Arabic name in it.
- **Spacing after each cluster in reading order:** mixed directions leave a gap beyond the line's edge.
- **Space as a margin the layout places:** needed to drop it at page tops, but changes the layout contract now.
- **Justifying with glyph spacing as well:** closer to print typesetting, but it spreads letters apart.
