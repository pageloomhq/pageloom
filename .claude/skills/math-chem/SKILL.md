---
name: math-chem
description: Formulas: LaTeX model, math layout, chemistry, formula editor, matrices, aligned equations, MathML and speech.
---

# Math and chemistry formulas

Source of truth: `docs/design/math.md`, details in `docs/specs/math-chem-design.md`. Behaviour reference (not code to copy):
`docs/prototypes/formula-editor-prototype.html`.

## Non-negotiable rules

- **Canonical LaTeX is the stored format.** The round-trip rule must hold:
  `parse(serialize(T))` equals T, and serializing twice gives identical text. Any change to the parser,
  serializer or tree types needs the fast-check round-trip tests to pass.
- **Supported subset only** (design section 4). Unknown commands are positioned errors, never silently
  dropped. Input limits: 10,000 characters, nesting depth 64.
- **Parser:** recursive descent; skip whitespace before checking stop conditions; no regex parsing of structure.
- **Layout uses the font's MATH table** for every size and gap. Never hard-code TeX dimensions in points;
  read them through the `MathFontMetrics` interface.
- **Variables use Mathematical Italic Unicode glyphs** from the math font, not synthesized italics.
- **Unary minus:** a `-` or `+` at the start of a row or after an operator, relation or open bracket is
  unary and gets no binary spacing.
- **Portable code:** `packages/core/src/math` and `packages/engine/src/math` must not import React,
  `node:*` or `bun:*`. Layout returns boxes and display-list items only.
- **Text inside formulas** (`\text{}`) goes through the normal text shaper so any script works.
- **Chemistry:** element symbols are units (`Fe`), digits after an element or `)`/`]` are subscripts,
  leading digits are coefficients, `^` or a trailing `+`/`-` is a charge, `->` `<=>` `<-` are arrows.
- **Validation:** formula fields use the `latex` / `latexChem` rules; errors carry path and position and
  rejected payloads are never billed.
- **Matrices:** one `matrix` node with a `kind` (`pmatrix`, `bmatrix`, `vmatrix`, `Bmatrix`, `matrix`,
  `cases`), cells stored row by row; editor sizes 1 × 1 to 10 × 10; Enter adds a row below and `&` adds a
  column to the right inside a grid; deleting the last row or column deletes the matrix.
- **Editor commands** are pure functions `(tree, cursor, args) => { tree, cursor }` in
  `packages/core/src/math/commands.ts`; the designer only calls them.

- **Editor selection:** selection lives within one box; typing replaces it, Backspace deletes it, and `(` `[` `|` `/`,
  √ and accents wrap it (selection becomes the numerator for `/`). Aligned equations are a `matrix` of kind
  `aligned` (two columns per `&`, Enter adds a line starting in the left column).
- **Accents** (`hat bar vec dot ddot tilde`, plus `overline`, `widehat`, `overrightarrow` aliases) are one node
  type with a `kind`; chemistry arrows accept `[above][below]` conditions.
- **Full scope** is in spec section 14; check it before adding a feature so names and LaTeX stay consistent.

## Tests expected with every change

Round-trip property tests, parser corpus, chemistry tokenizer table, box-metric unit tests, golden
images under `tests/golden/math-*` and `tests/golden/chem-*`, and speech snapshots. Never approve golden
snapshots yourself; give the user the approve command.
