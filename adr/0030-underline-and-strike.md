# 0030. Underline and strike

- Status: accepted
- Date: 2026-12-03

## Context

Marks may underline or strike text. A line box held glyph runs and tab leaders only.

## Decision

- A line box gains optional `decorations`: horizontal strokes of the same shape as `leaders`, drawn after the
  line's runs. The display list is unchanged; each stroke becomes one `path` command.
- Position and thickness come from the `post` and `OS/2` tables of the first font of the text's style, not of a
  fallback font, so a phrase in several scripts has one straight line. Without them: shares of the em.
- Numbers that are missing, thicker than a quarter of the em or more than the em from the baseline are not
  used.
- A ligature is shaped apart where underline or strike changes inside it before a letter with a case, so that
  the mark is not lost. Elsewhere, as in Arabic and Devanagari, a ligature keeps the marks of its first
  visible character (adr/0020), because cutting it apart would change the writing.
- A stroke takes the colour and size of its text. It runs over spaces between decorated words, not over the
  space a line ends at, and stops at tabs.
- Underlines are broken where any glyph of the line has ink in the band they cover, from the glyph outlines
  (curves cut into straight pieces), with room as wide as the stroke on both sides. Shorter pieces are left
  out. Strikes are not broken. The font's position would otherwise run through the dots below Arabic letters,
  which tell letters apart.

## Consequences

- Plugins that move line boxes must move their decorations too.
- One underlined phrase may become many paths.
- Text of another size within a phrase has its own stroke, at its own depth.
- Decorations are not marked in tagged output yet.

## Alternatives considered

- **Underlines through the ink:** unreadable dots.
- **Gaps from glyph boxes:** wide, deep letters would lose most of their line.
- **Moving the underline down for some scripts:** deeper marks would still cross it.
- **Reusing `leaders`:** one field for two meanings, drawn at different times.
- **A display list command:** the writer and canvas would have to learn what a path already says.
