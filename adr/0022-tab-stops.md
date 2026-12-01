# 0022. Tab stops

- Status: accepted
- Date: 2026-12-01

## Context

Item 1.2 sets tab stops. Model v2 has them, with four alignments and four leaders, but the design only names
them, and `ResolvedStyle` did not carry them (adr/0012). Left stops are built first; the other alignments and
leaders follow, and until then are rejected.

## Decision

`ResolvedStyle` gains optional `tabStops`. A style's list replaces the one below it, and an empty list removes it.

- **Positions** are points from the start of the paragraph's box, not from its indents.
- **Default stops** are every 36 pt, for a tab with no given stop after it. This is a value of the engine, not of
  the template.
- A tab takes the first stop after the text before it, so it always moves forward.
- A stop beyond the line's end holds the text at that end. One tab may stand there; a further one with nothing
  of any width between them goes to the next line.
- A style takes at most 64 tab stops.
- **Line breaks:** a line may end after any tab. For the narrowest width, tabs take no room.
- **Alignment:** a line is set from its start and then aligned as a whole, so in a centred or end-aligned line
  the stops move with it. Justification stretches only the spaces after a line's last tab.
- Letter spacing is added neither to a tab nor to the letter before it.
- The text between tabs is shaped and put in bidi order by itself. A tab draws no glyph.
- Tabs in right-to-left paragraphs are rejected.
- Decided for the next part: center, right and decimal text that does not fit before its stop starts where the
  text before it ends; decimal stops align on the first `.`, and act as right stops without one; leaders are
  vector shapes, not text.

## Consequences

- Data values may contain tabs.
- PDF readers see a gap where a tab was, and may copy it as a space or nothing.
- A hanging indent does not add a tab stop, as it does in some word processors.
- Comma decimals are not aligned.

## Alternatives considered

- **Default stops in the template:** a new model field and format version for a value few would change.
- **Positions from the indent:** stops would move when an indent changes, unlike in word processors.
- **Drawing the tab as a space glyph:** one glyph cannot copy as both a space and a tab.
