# 0031. Superscript and subscript

- Status: accepted
- Date: 2026-12-03

## Context

Marks may set text as `super` or `sub`. Fonts give a size and offset for each in `OS/2`; few have special
glyphs for all characters.

## Decision

- The text's own glyphs are drawn smaller and moved, by the `OS/2` size and offset of the first font of the
  style. Missing or unusable numbers: 0.65 em, raised 0.35 em or lowered 0.14 em.
- A line keeps the height of the text's full size, and grows only by what raised or lowered text sticks out of
  it. Lines without such text are as before.
- Underlines stay at the depth and thickness of the full size. Strikes follow the moved text.
- Letter spacing may close letters up by at most a quarter of the size they are drawn at.
- A box's smallest size for shrinking counts the full size, not the smaller one drawn.
- Shaping stops where text is raised or lowered: no ligature or kerning crosses it.

## Consequences

- Shrunk glyphs look lighter than designed superscript glyphs.
- Superscripts inside superscripts, and one above a subscript, are for math layout, not marks.

## Alternatives considered

- **The OpenType `sups` and `subs` features:** most fonts cover only some digits and letters.
- **Fixed line height regardless:** raised text could run into the line above.
