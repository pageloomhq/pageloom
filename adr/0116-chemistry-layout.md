# 0116. Chemistry in formulas: an mhchem subset

- Status: accepted
- Date: 2026-12-16

## Context

2.11 M2 (docs/specs/math-chem-design.md, section 6). `\ce{…}` must set chemical formulas and equations
without a second layout engine, and its text is stored in canonical LaTeX like the rest of a formula.

## Decision

- `core/src/math/chem.ts`: `chemTokens(text, offset)` reads the mhchem subset into tokens (element,
  coefficient, count, charge, isotope, state, brackets, plus, hydrate dot, arrows with `[above][below]`
  conditions, gas, precipitate, `\` symbols, text, space). No regular expressions; errors carry the
  position in the whole formula, and the LaTeX parser rejects a `\ce{}` the tokenizer refuses. The stored
  text is kept verbatim, so round trips are unchanged.
- Element symbols are units; digits after an element, `)` or `]` are counts; leading digits are
  coefficients; `^` or a trailing `+`/`-` is a charge; `^{III}` is an oxidation state; `^{14}_{6}C` is an
  isotope.
- `engine/src/math/chem-layout.ts` sets the tokens with the math layout helpers: upright glyphs, counts
  and charges as one pair of scripts through the same rule as math scripts (`attach`), isotopes as
  right-aligned prescripts, `-` drawn as U+2212, states at 85%, `+` with 4mu each side, hydrate dot U+22C5,
  arrows (→ ← ⇌ ↔) stretched by horizontal variants or assemblies to cover their script-size conditions
  (at least 1.5em) and centred on the axis, gas ↑ and precipitate ↓.
- Golden `chem-reactions`; its canvas matches the PDF.

## Consequences

- Noto Sans Math has no horizontal constructions for ⇌ and ↔, so those keep their natural width; → and ←
  stretch. A font with constructions (STIX Two Math) would stretch all four.
- Text in `\ce{}` is still set glyph by glyph in the math font; the text shaper comes with the formula plugin.
