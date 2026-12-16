# 0115. Math layout from the OpenType MATH table

- Status: accepted
- Date: 2026-12-16

## Context

2.11 M1 (docs/specs/math-chem-design.md, section 5). harfbuzzjs 1.6.4 does not expose the `hb_ot_math_*`
functions, so the spec's fallback applies: our own MATH table reader.

## Decision

- `engine/src/math/ot-math.ts` reads the MATH table from the font bytes: all constants, italic corrections,
  top accent attachments, extended shapes, and vertical and horizontal size variants and glyph assemblies.
  A missing or damaged table gives none, never a throw; parsed tables are cached per file.
- `MathFont` (`font.ts`) is all layout asks of a font: constants, glyphs by code point, glyph boxes from
  harfbuzz extents, italic corrections and constructions, in font units.
- `layoutMath(tree, { font, size, style })` is pure and returns a box in points, y up: TeX's appendix G
  rules with every size and gap from the MATH table. Four styles with cramped styles; Mathematical Italic
  letters and Greek, upright digits, capital Greek and function names; TeX's atom spacing table with binary
  operators turned ordinary at the start or after an operator, relation, open bracket or punctuation (unary
  minus); fractions on the axis; scripts with italic correction; radicals and indices; delimiters by size
  variant, else an assembly of parts, centred on the axis; big operators with display variants, limits
  above and below in display style and at the side inline and for integrals; matrices and cases centred on
  the axis with a minimum row height for empty cells. `\,` and the other spaces are kept as TeX does.
- `mathCommands(box, …)` turns a box into display-list commands: one glyph run per size (script `Zmth`,
  the drawn characters as its text) and rules as filled rectangles. Exported from `internal.ts` until the
  formula plugin (M3) needs a public API.
- Golden `math-constructs` covers every construct with Noto Sans Math; its canvas matches the PDF.

## Consequences

- Noto Sans Math is the font until another is approved: its largest summation sign is shorter than its
  own `displayOperatorMinHeight`, so display sums are its largest variant. STIX Two Math, the spec's default,
  is not in `assets/fonts` yet.
- `\text{}` and `\ce{}` are set glyph by glyph in the math font for now; the text shaper (any script) comes
  with the formula plugin in M3, chemistry formatting in M2. Math kerning (cut-ins) is not applied yet.
