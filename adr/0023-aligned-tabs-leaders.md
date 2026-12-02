# 0023. Aligned tab stops and leaders

- Status: accepted
- Date: 2026-12-02

## Context

adr/0022 built left stops and decided the main rules for the rest. Leaders are shapes, but a line box held
only glyph runs, and some cases of fitting and justification were open.

## Decision

- A line box gains optional `leaders`: horizontal strokes, each a start, a length and a `Stroke`, measured as
  the line's runs are. The display list is unchanged; each stroke becomes one `path` command.
- Center and decimal text also does not pass the line's end if it can start before its stop; a stop beyond the
  end holds right, center and decimal text at that end.
- A line whose last tab went to a center, right or decimal stop is not justified.
- A leader takes the size and colour of its tab. Dots and dashes stand at multiples of their pitch from the
  box's left edge, so they line up between lines; they keep 0.15 em from the text. A line leader fills the gap.
- Where not one dot or dash fits, none is drawn.

## Consequences

- Plugins that move line boxes must move their leaders too.
- Copied and searched text has no leader characters.
- A decimal number wider than the room after its stop moves left of the others' points.

## Alternatives considered

- **Leader glyphs:** they would be copied and searched as text.
- **One path per dot:** many commands for what one dashed stroke says.
