# 0014. Choosing fonts

- Status: proposed
- Date: 2026-12-01

## Context

Item 1.1 chooses a font for every character: from the style, then by script and language
(`docs/design/fonts.md`). The resource provider and resolved style of `contracts.md` did not say enough.

## Decision

`contracts.md` is updated to match.

- A resolved style has `fallback`, the style's font families. The engine asks `font()` for each: by the
  template's entry for the family, or else as a built-in one with an ID no template font has.
- `fallbackFonts` is asked for the script of each letter, with the style's language. For a shared character
  no loaded font has, it is asked for the scripts that use it, then `Zsym` (symbols) and `Zsye` (emoji), until
  one returns a font with it. The order a provider returns is its order of preference for that script.
- A character is set in the first font that has it: the style's own, then the fallbacks for its script, then
  for a shared character those for symbols or emoji, then any other. A shared character stays in the font
  before it where it can.
- A language must be letters, digits and hyphens, up to 35 characters (`template.lang`).
- A paragraph's line height comes from its first font and the fonts its lines are set in, not from every font
  loaded for the style.

## Consequences

- Lines of Latin text are no longer as high as Arabic or Devanagari ones in other paragraphs, which changed the
  slice and stack-and-row golden snapshots.
- A paragraph's lines may be a different height at another width, if wrapping changes a character's font.
- Rows of one table can differ in height with their scripts.
- A missing face or family is still an error until warnings arrive (item 1.1, part B2).

## Alternatives considered

- **Line height from the first font only:** tall scripts can overlap.
- **Line height from the whole chain:** one paragraph changes the layout of others.
