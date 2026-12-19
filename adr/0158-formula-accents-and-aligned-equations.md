# 0158. Formula accents and aligned equations

- Status: accepted
- Date: 2026-12-19

## Context

Milestone M4 of the formula editor (build item 4.9, `docs/specs/math-chem-design.md` section 14.1 and
14.8) lists aligned equations and accents, and the prototype has both (Structures tab, "Aligned steps"
sample). Section 4 of the spec had them as a later milestone, so the math tree (adr/0114) had neither.

## Decision

- **Accents:** a node `{ t: 'accent', kind, body }` with `kind` one of `hat`, `bar`, `vec`, `dot`,
  `ddot`, `tilde`. LaTeX `\hat{…}` and so on; `\overline`, `\widehat`, `\widetilde` and
  `\overrightarrow` are read as `bar`, `hat`, `tilde` and `vec`, and the canonical LaTeX writes the kind's
  own command. The body is one slot, so the editor treats an accent like a square root.
- **Layout:** `bar` is a rule from the MATH table's overbar constants. The others use the font's
  combining mark (U+0302, U+0303, U+0307, U+0308, U+20D7, with spacing forms as fallback), the widest
  horizontal variant that still fits over the body, placed at the base glyph's top accent attachment (the
  middle for more than one glyph) and raised by how much the body is taller than `accentBaseHeight`.
- **Aligned equations:** a new grid kind `aligned` on the existing matrix node
  (`\begin{aligned} … \end{aligned}`). Columns alternate right and left aligned with no gap inside a
  pair and 2 em between pairs; cells keep the display style; a right-hand cell is laid out after an empty
  atom so `&=` spaces the relation as LaTeX does. Speech: "2 aligned equations; …; end equations".
- **MathML in:** `<mover>` with an `<mo>` accent mark becomes an accent; an `<mtable>` whose
  `columnalign` starts `right left` becomes aligned equations.
- `array`, `\underbrace` and other accents stay out until needed.

## Consequences

- Older readers of the tree must handle the new node and kind; all in this repository do. Existing
  formulas and their output are unchanged.
- The studio's formula editor (4.9) can insert both, and its palette lists them.
