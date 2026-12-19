# Math and chemistry formula component · Design

> **Note:** written before template model v2. Where this spec mentions elements, frames or `pages[].elements`, read them as v2 blocks and sections (`docs/design/model.md`). Files in `docs/design/` win on any conflict.

Status: proposed · Owner: Pageloom core · Related: `docs/design/` (Rendering engine, Designer,
Data validation rules), `docs/prototypes/formula-editor-prototype.html`

A WIRIS-style formula component for Pageloom: users build math and chemistry formulas with a
structural editor, the engine lays them out with real math-font rules, and every formula imports and
exports LaTeX. API customers can also send LaTeX in payloads and get typeset formulas without any editor.

---

## 1. Goals and scope

### In scope

- **Math:** fractions, roots, sub and superscripts, brackets that grow, big operators with limits
  (∑ ∏ ∫ ∮ lim), matrices, functions (sin, log…), Greek letters, common relations and operators,
  aligned multi-line equations (later milestone).
- **Chemistry:** formulas with automatic subscripts, charges, isotopes, states, hydrates, reaction
  arrows (→ ⇌ ←) with optional conditions above and below; mhchem `\ce{…}` syntax.
- **LaTeX** import and export for a defined subset (section 4); **MathML** export; **spoken text**
  for screen readers.
- **Engine layout** with OpenType MATH fonts, drawn through the existing display list into PDF and canvas.
- **Template integration:** a block formula element, an inline formula node inside rich text, and
  data binding so a payload field can hold LaTeX.
- **Structural editor** drawn by our engine (Phase 4), reusing the custom rich-text editor foundations.

### Out of scope (for now)

- Full TeX: user macros, `\def`, programmable TeX. We support a fixed subset only.
- Structural chemistry diagrams (rings and bonds). A later option is integrating Ketcher (Apache 2.0)
  and drawing its output as vector images; output would be SMILES or MOL, not LaTeX.
- Handwriting recognition and computer algebra (solving, simplifying, evaluating).

### Reference prototype

`docs/prototypes/formula-editor-prototype.html` shows the intended editing behaviour: keys, palette,
cursor movement, chemistry auto-formatting, LaTeX output and spoken text. It is drawn with HTML and CSS
and is a **behaviour reference only**; the real component is drawn by the engine.

---

## 2. Where the code lives

| Package | Path | Contents | Portable |
|---|---|---|---|
| core | `packages/core/src/math/` | Tree types, LaTeX parser and serializer, MathML export, speech, chemistry tokenizer, editor commands | Yes |
| engine | `packages/engine/src/math/` | OpenType MATH table reader, box model, layout rules, stretchy glyphs, chemistry layout, display-list output | Yes |
| plugins | `packages/plugins/src/formula/` | Formula element plugin: props schema, measure, render; inline formula node for rich text | Render half yes |
| designer | `packages/designer/src/math-editor/` | Structural editor, palette, keyboard map (Phase 4) | Browser |
| assets | `assets/fonts/math/` | STIX Two Math (default), Noto Sans Math, Latin Modern Math, Fira Math | n/a |
| tests | `tests/golden/math-*`, `tests/golden/chem-*` | Golden templates per construct | n/a |

All rules in `CLAUDE.md` apply: core and engine code must not import React, `node:*` or `bun:*`;
the engine emits display-list items only; units are points.

---

## 3. Data model

### 3.1 Math tree (in memory)

```ts
// packages/core/src/math/types.ts
export type MathRow = { items: MathNode[] };

export type MathNode =
  | { t: 'char'; v: string }                       // letter, digit or operator character
  | { t: 'sym'; name: string }                     // \alpha, \pm, \infty … (name without backslash)
  | { t: 'fn'; name: string }                      // \sin, \log …
  | { t: 'text'; v: string }                       // \text{…}, upright, shaped as normal text
  | { t: 'frac'; num: MathRow; den: MathRow }
  | { t: 'sup'; body: MathRow }                    // attaches to the previous atom at layout time
  | { t: 'sub'; body: MathRow }
  | { t: 'sqrt'; body: MathRow }
  | { t: 'root'; index: MathRow; body: MathRow }
  | { t: 'delim'; left: Delim; right: Delim; body: MathRow }   // \left( … \right)
  | { t: 'bigop'; name: 'sum' | 'prod' | 'int' | 'oint' | 'iint' | 'lim'; lower: MathRow; upper: MathRow }
  | { t: 'matrix'; kind: MatrixKind; rows: number; cols: number; cells: MathRow[] }   // cells row by row
  | { t: 'ce'; text: string };                     // chemistry: mhchem source, formatted at layout

export type Delim = '(' | ')' | '[' | ']' | '{' | '}' | '|' | '‖' | '⟨' | '⟩' | '';

// Matrix-like grids share one node; the kind decides brackets and alignment
export type MatrixKind = 'pmatrix' | 'bmatrix' | 'vmatrix' | 'Bmatrix' | 'matrix' | 'cases';
```

Design notes:

- **Scripts are separate nodes** (`sup`, `sub`) that follow their base, exactly like the prototype.
  This keeps editing simple (type `^` anywhere). Layout pairs each script run with the preceding atom;
  a script with no base gets an empty base.
- **Slots** are the rows inside a node (`num`, `den`, `body`, `index`, `lower`, `upper`, `cells`).
  A helper `slots(node): MathRow[]` gives them in navigation order.
- Parent links and cursor paths are computed, not stored (see section 7.1).

### 3.2 Canonical storage: LaTeX

Formulas are **stored as canonical LaTeX** in templates and payloads, and parsed into the tree when
needed. Reasons: human-readable, portable, the format API customers already have, and easy to diff.
This works only because of a hard guarantee:

> **Round-trip rule:** for every tree T the editor can produce, `parse(serialize(T))` equals T, and
> `serialize(parse(serialize(T)))` equals `serialize(T)`. Enforced by property tests (section 10).

Record this decision as an ADR ("Formulas are stored as canonical LaTeX").

### 3.3 Template integration

```ts
// Formula element props (packages/plugins/src/formula/schema.ts)
{
  mode: 'math' | 'chem',
  latex: string,              // canonical LaTeX, e.g. "x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}" or "\\ce{H2O}"
  display: 'block' | 'inline',
  fontId?: string,            // math font; default STIX Two Math
  size: number,               // points
  align: 'start' | 'center' | 'end',
  color?: string,
  altText?: string            // overrides generated spoken text
}
```

- **Block formula element:** a normal element with a frame, placed on the page like text or images.
- **Inline formula node:** inside rich text (`{ type: 'formula', latex, mode }`), laid out on the text
  line with its baseline matched to the text baseline.
- **Data binding:** an element with `binding: 'question.formula'` takes LaTeX from the payload:

```json
{ "question": { "text": "Simplify the following expression.", "formula": "\\frac{x^2-1}{x+1}" } }
```

- **Validation:** a new rule type `latex` (and `latexChem`) in `packages/core/src/validation`. Parse
  errors become normal validation errors with the path and position:
  `{ "path": "question.formula", "rule": "latex", "message": "Unknown command \\fracc at position 1" }`.
  Rejected payloads are not billed, as with all validation.

---

## 4. Supported LaTeX subset

| Area | Supported |
|---|---|
| Groups and scripts | `{…}`, `^`, `_`, single-token arguments (`x^2`, `a_i`) |
| Fractions | `\frac`, `\dfrac`, `\tfrac` |
| Roots | `\sqrt{…}`, `\sqrt[n]{…}` |
| Delimiters | `\left` / `\right` with `( ) [ ] \{ \} | \| \langle \rangle .` |
| Big operators | `\sum \prod \int \oint \iint \lim` with `_` and `^` limits |
| Functions | `\sin \cos \tan \sec \csc \cot \arcsin \arccos \arctan \sinh \cosh \tanh \log \ln \exp \max \min \det \gcd` |
| Greek | all lowercase and the uppercase letters that differ from Latin |
| Symbols | `\pm \mp \times \cdot \div \leq \geq \neq \approx \equiv \propto \infty \to \rightarrow \leftarrow \Rightarrow \partial \nabla \in \notin \subset \cup \cap \forall \exists \ldots \cdots \circ \angle \perp \parallel` |
| Matrices and grids | `pmatrix`, `bmatrix`, `vmatrix`, `Bmatrix`, `matrix`, `cases` and `aligned` environments with `&` and `\\`; up to 10 × 10 in the editor, 50 × 50 from LaTeX |
| Accents | `\hat \bar \vec \dot \ddot \tilde`; `\overline \widehat \widetilde \overrightarrow` read as these (adr/0158) |
| Text | `\text{…}`, `\mathrm{…}` |
| Spacing | `\, \; \: \! \quad \qquad` (accepted; layout uses its own spacing rules) |
| Chemistry | whole formula `\ce{…}` with the mhchem subset in section 6 |
| Later milestone | `array` environment (with column alignment and lines), `\underbrace` |

**Parser requirements**

- Recursive descent, in `packages/core/src/math/latex-parse.ts`, no regex-based parsing of structure.
- Skip whitespace before checking any stop condition (the prototype bug: `" \\right"` and `" \\\\"` failed).
- Errors carry `position` and a plain-language message; never throw raw exceptions out of the module.
- Limits: input length 10,000 characters, nesting depth 64 (stops hostile payloads).

**Canonical serializer rules**

- Braces only when a group has more than one item or a single non-character node: `x^2`, `x^{10}`.
- A space after a control word when the next character is a letter: `\alpha x`, `\sin x`.
- `\left( … \right)` with single spaces inside; matrices as `\begin{pmatrix} a & b \\ c & d \end{pmatrix}`.
- Empty slots serialize as `{}`.
- No trailing whitespace.

---

## 5. Layout engine

Math layout follows TeX's rules (TeXbook Appendix G), using the font's OpenType **MATH** table for every
size and gap instead of hard-coded numbers.

### 5.1 Box model

```ts
type Box = {
  width: number; ascent: number; descent: number; italic: number;   // points
  kind: 'ord' | 'op' | 'bin' | 'rel' | 'open' | 'close' | 'punct' | 'inner';
  items: DisplayItem[];          // glyph runs and rules, relative to the box origin (baseline-left)
  source?: { node: MathNode; slot?: number };   // for hit testing in the editor
};
```

Layout is a pure function: `layoutMath(tree, { font, size, style }) → Box`. The plugin converts the root
box into display-list items at the element's position.

### 5.2 Rules to implement

- **Math styles:** display, text, script, scriptscript; script sizes from `ScriptPercentScaleDown` and
  `ScriptScriptPercentScaleDown`.
- **Letters:** variables use the Mathematical Italic Unicode block (for example U+1D465 for *x*) from the
  math font, not a synthesized italic. Digits and function names stay upright.
- **Spacing between atoms:** TeX's table of spaces between ord, op, bin, rel, open, close, punct and inner
  (thin, medium, thick spaces), including turning a binary minus into a unary sign after an operator,
  relation, open bracket or at the start (the prototype's `isUnary`).
- **Fractions:** numerator and denominator shifts, gaps and rule thickness from the MATH constants
  (`FractionNumeratorShiftUp`, `FractionDenominatorShiftDown`, `FractionRuleThickness`, `AxisHeight`, and
  their display-style variants); the bar sits on the math axis.
- **Scripts:** `SuperscriptShiftUp`, `SubscriptShiftDown`, `SubSuperscriptGapMin` and related constants;
  use the base's italic correction for superscripts.
- **Radicals:** radical glyph size variants or assembly to cover the body; `RadicalVerticalGap`,
  `RadicalRuleThickness`, `RadicalExtraAscender`; index placement from `RadicalDegreeBottomRaisePercent`.
- **Stretchy delimiters:** try the glyph's size variants (MathVariants), then build a glyph assembly from
  parts if no variant is tall enough. The delimiter covers the body's ascent and descent around the axis.
- **Big operators:** display-style size variant; limits above and below for ∑ ∏ lim in display style,
  at the side for integrals and in inline text style.
- **Matrices:** column widths from the widest cell, rows on shared baselines, gaps from constants,
  wrapped in stretchy delimiters for `pmatrix` and friends; the whole grid is centred on the math axis.
- **Cases (piecewise):** a two-column grid with left-aligned columns, a wider gap before the condition
  column, and only a left brace stretched to the full height.
- **Empty cells:** keep the height of a normal row so a half-filled matrix doesn't collapse while editing.

### 5.3 Reading the MATH table

HarfBuzz implements the MATH table (`hb_ot_math_*` functions). First check whether harfbuzzjs exposes them.
If not, write a small reader in `packages/engine/src/math/ot-math.ts` that parses the MATH table bytes
(constants, glyph info with italic corrections and kerning, variants and assemblies). Cache parsed data per
font. Either way, layout code only talks to an internal `MathFontMetrics` interface.

### 5.4 Fonts

Default: **STIX Two Math** (SIL Open Font License). Also offered: Noto Sans Math (OFL), Fira Math (OFL),
Latin Modern Math (GUST Font License). `\text{…}` uses the template's normal text font and the regular
text shaper, so Hindi or Arabic text inside formulas still shapes correctly.

---

## 6. Chemistry

Chemistry formulas are stored as mhchem source inside `\ce{…}` and formatted by a tokenizer, then laid
out as text with script boxes. Start from the prototype's `chemTokens` rules and extend:

| Input | Result | Rule |
|---|---|---|
| `H2O` | H₂O | digit after an element symbol or `)` / `]` becomes a subscript |
| `2H2` | 2H₂ | digit at the start of a species stays a coefficient |
| `SO4^2-`, `Fe^{3+}` | SO₄²⁻, Fe³⁺ | `^` starts a charge, braces optional |
| `OH-`, `Na+` | OH⁻, Na⁺ | trailing + or − before a space or the end is a charge |
| `^{14}C` | ¹⁴C | isotope mass number before an element |
| `(aq) (s) (l) (g)` | (aq) (s) (l) (g) | state symbols, slightly smaller |
| `CuSO4*5H2O` | CuSO₄·5H₂O | `*` becomes a centre dot for hydrates |
| `->`, `<=>`, `<-` | →, ⇌, ← | reaction arrows, chemistry accent colour optional |
| `->[\Delta][cat]` | arrow with Δ above and "cat" below | conditions over and under the arrow; arrow stretches to fit |
| ` + ` | + | spaced operator between species |

Element symbols are read as units (`Fe`, not `F e`) for speech and for validation. A later option is an
element check (warn on `Xx`, which is not an element).

---

## 7. Structural editor (Phase 4)

The editor is drawn by the engine on canvas and reuses the custom rich-text editor foundations
(input handling, caret drawing, undo). Behaviour follows the prototype.

### 7.1 Cursor and commands

- **Cursor:** `{ path: [nodeIndex, slotIndex][], index }`, a path from the root row to the active row,
  plus the position inside it. Paths survive undo and redo.
- **Commands** are pure functions in `packages/core/src/math/commands.ts`: `insertChar`, `insertSymbol`,
  `insertTemplate(kind)`, `makeFraction`, `moveLeft`, `moveRight`, `moveUp`, `moveDown`, `tabNext`,
  `tabPrev`, `exitSlot`, `backspace`, `deleteForward`, `selectRange`, `wrapSelection(kind)`. Each takes
  `(tree, cursor, args)` and returns `{ tree, cursor }`; the designer's undo history stores them.
- **Selection:** a range within one row; wrapping a selection in a template puts it in the first slot.

### 7.2 Keyboard map

| Key | Action |
|---|---|
| Letters, digits, `+ - = < > , ! \|` | Insert character (minus becomes − when drawn) |
| `/` | Fraction from the preceding atom run (letters, digits, Greek, scripts; or one structure) |
| `^`, `_` | Superscript, subscript; cursor enters the new box |
| `(`, `[` | Growing brackets; `)` or `]` at the end of the brackets leaves them |
| `\` + name + Space/Enter/Tab | Command (Greek, symbols, functions, templates); Escape cancels |
| `*` | Centre dot |
| ← → | Move by atom, entering and leaving boxes |
| ↑ ↓ | Numerator ↔ denominator, upper ↔ lower limit, matrix rows |
| Tab, Shift+Tab | Next or previous box; leaves the structure after the last box |
| Backspace | Delete previous atom; on a filled structure, enter it; on an empty structure, delete it |
| Enter (in a matrix or cases) | Add a row below and move to it, same column |
| `&` (in a matrix or cases) | Add a column to the right and move to it |
| Ctrl/Cmd+Z, Ctrl/Cmd+Y | Undo, redo |
| Ctrl/Cmd+C, Ctrl/Cmd+V | Copy as LaTeX and MathML; paste LaTeX is parsed into the tree |

In chemistry mode the editor is linear text over the mhchem source, with the caret moving by formatted
token (an arrow `->` is one step), as in the prototype.

### 7.3 Palette

Tabs and keys as in the prototype. Math: Structures (fraction, roots, scripts, square, brackets, absolute
value, matrix size picker, piecewise cases), Greek, Operators, Calculus (∑ ∏ ∫ ∮ lim, sin cos log, ∂ ∞). Chemistry: Reactions, Charges,
States, Common species. Every key has a tooltip showing its keyboard shortcut. The palette is data
(`palette.ts`), so new keys need no code changes.

### 7.4 Matrices, determinants and piecewise functions

Matrices are the most common "complex equation" in exam papers, so they get their own insertion and
editing tools (see the prototype's Structures tab).

**Size picker.** The palette's matrix key opens a popover:
- A 6 × 6 grid of cells: hovering or keyboard focus highlights a rectangle from the top-left ("3 rows ×
  4 columns"); clicking inserts that size.
- Rows and Columns number fields for sizes up to 10 × 10; Enter inserts.
- Bracket style: `( )`, `[ ]`, `| |` (determinant), `{ }`, None, and Cases.
- Opens on the last used size and style; Escape closes and returns focus to the formula.
- After inserting, the cursor is in the first cell.

**Matrix toolbar.** While the cursor is anywhere inside a matrix (including inside a fraction in a cell),
a contextual toolbar shows the size and current cell ("Matrix 3 × 4, row 2, column 3") and offers:
Row above, Row below, Column left, Column right, Delete row, Delete column, the bracket styles, and
Delete matrix. Deleting the last row or column deletes the matrix. Every action is one undo step.

**Commands** (pure, in `packages/core/src/math/commands.ts`): `insertMatrix(rows, cols, kind)`,
`addRow(at)`, `addColumn(at)`, `deleteRow(at)`, `deleteColumn(at)`, `setMatrixKind(kind)`,
`deleteMatrix()`. Cells are stored row by row, so adding a column rebuilds the cell list row by row.

**Navigation inside grids:** ← → move cell to cell along a row and wrap to the next row; ↑ ↓ move
between rows in the same column; Tab moves to the next cell and leaves the grid after the last one.

**Speech:** matrices read as "a 3 by 3 matrix; row 1: a, b, c; …; end matrix", `vmatrix` as "the 3 by 3
determinant", and cases as "2 cases; x if x is greater than or equal to 0; minus x if x is less than 0;
end cases". `\det` directly before a `vmatrix` is not read twice.

### 7.5 Drawing and hit testing

- Boxes keep their `source` node and slot, so a click maps to the nearest row and index.
- Empty slots draw as dashed placeholder boxes; the active slot is tinted.
- A status label reports where the cursor is ("Fraction, denominator"), also announced to screen readers.

### 7.6 Accessibility

- A visually hidden live region announces the spoken text of the current slot and changes.
- A hidden MathML mirror of the formula lets screen readers with math support read it natively.
- Every editor action works by keyboard alone.

---

## 8. Outputs

| Output | Where | Notes |
|---|---|---|
| Typeset formula | PDF and canvas, via display list | Math font glyphs embedded and subset like other fonts; ToUnicode maps to the real Unicode math characters so copied text is meaningful |
| LaTeX | Stored value, Copy, API | Canonical serializer (section 4) |
| MathML | Copy, accessibility mirror, tagged PDF | Presentation MathML from the tree |
| Spoken text | Screen readers, PDF alternative text | Rules as in the prototype ("the fraction 1 over n squared, end fraction"); `altText` prop overrides |
| Tagged PDF | Phase 2 tagging | Each formula is a `Formula` structure element with alternative text; MathML as an associated file is a later PDF 2.0 option |

---

## 9. API behaviour

- `POST /v1/templates/:id/generate` accepts LaTeX strings in any field bound to a formula element or
  used in an inline formula node.
- Validation runs the LaTeX parser before rendering; all errors are returned at once with paths and
  positions; nothing is billed for rejected payloads.
- `POST /v1/templates/:id/validate` checks formulas too (free dry run).
- The template's data schema marks formula fields with `format: "latex"` or `"latex-chem"` so SDKs and
  forms can show the right input.

---

## 10. Testing

| Kind | What | Tool |
|---|---|---|
| Round trip | Random trees → LaTeX → tree are equal; LaTeX → tree → LaTeX is stable | fast-check in `bun test` |
| Parser corpus | 200+ real formulas (textbook, exam papers) parse; known-bad inputs give the right error and position | `bun test` |
| Chemistry tokenizer | Every row of the table in section 6, plus tricky cases (`->` vs charge `-`) | `bun test` |
| Box metrics | Fraction bar on the axis, script shifts, delimiter covers body, unary vs binary minus | `bun test` with a fixed font |
| Golden images | One golden template per construct (fraction, root, matrix, integral, limits, chemistry reaction, inline formula in a Hindi sentence) | mupdf + pixelmatch |
| Canvas equals PDF | Same display list on both backends | Playwright |
| Editor commands | Every key in section 7.2 from defined start states; undo restores tree and cursor | `bun test`, then component tests in Phase 4 |
| Matrix operations | Insert every size 1 × 1 to 10 × 10; add and delete rows and columns at the start, middle and end; deleting the last row or column removes the matrix; cursor lands in the expected cell; round trip for every kind | `bun test` with fast-check |
| Speech | Snapshot of spoken text for the corpus | `bun test` |
| Hostile input | 10,000-character and deeply nested LaTeX fails fast with a clear error | `bun test` |
| Performance | Layout of a typical formula under 2 ms in a warm process | Benchmark in CI |

---

## 11. Milestones and Claude Code prompts

Run one milestone per session, in order, following the build-step skill: plan first, tests with the code,
`/check`, then commit. Start each prompt with: *"Use the build-step and math-chem skills. Read
docs/math-chem-design.md, sections …"*.

| Milestone | Phase | Deliverable |
|---|---|---|
| M0 | After Phase 2 | Tree types, LaTeX parser and serializer, round-trip property tests |
| M1 | After Phase 2 | MATH table access, box model, layout for all math constructs, golden PDFs |
| M2 | After Phase 2 | Chemistry tokenizer and layout, golden PDFs |
| M3 | With Phase 3 | Formula plugin, inline formula node, data binding, `latex` validation rule, API support |
| M4 | Phase 4 | Structural math editor and palette in the designer |
| M5 | Phase 4 | Chemistry editing mode and palette |
| M6 | Phase 5 | MathML export, spoken text, accessibility mirror, tagged-PDF formulas |

### M0 · Tree and LaTeX

```text
Use the build-step and math-chem skills. Read sections 3 and 4 of docs/math-chem-design.md and use
docs/prototypes/formula-editor-prototype.html as a behaviour reference only. In packages/core/src/math
create the tree types, slots helper, the recursive-descent LaTeX parser with positioned errors and input
limits, and the canonical serializer. Add fast-check round-trip tests and a parser corpus test. Plan first.
```

### M1 · Math layout

```text
Use the build-step, math-chem and pdf-engine skills. Read section 5 of docs/math-chem-design.md. First
check whether harfbuzzjs exposes the hb_ot_math functions and report back before choosing between it and
our own MATH table reader. Then build packages/engine/src/math: MathFontMetrics, the box model, math
styles, atom spacing, fractions, scripts, radicals, stretchy delimiters, big operators and matrices,
emitting display-list items. Add golden templates tests/golden/math-* for each construct. Plan first.
```

### M2 · Chemistry

```text
Use the build-step and math-chem skills. Read section 6 of docs/math-chem-design.md. Implement the
mhchem-subset tokenizer in packages/core/src/math/chem.ts with a test for every table row, and the
chemistry layout in packages/engine/src/math/chem-layout.ts, including arrows with conditions. Add
golden templates tests/golden/chem-*. Plan first.
```

### M3 · Templates and API

```text
Use the build-step, math-chem, template-format and data-validation skills. Read sections 3.3 and 9 of
docs/math-chem-design.md. Add the formula element plugin and the inline formula node, data binding of
LaTeX strings, and the latex and latexChem validation rules with positioned errors. Add a golden
"question paper" template whose formulas come from data. Plan first.
```

### M4 and M5 · Editor (Phase 4)

```text
Use the build-step and math-chem skills. Read section 7 of docs/math-chem-design.md and open
docs/prototypes/formula-editor-prototype.html to match its behaviour. Implement the editor commands in
packages/core/src/math/commands.ts with tests for every key in 7.2 and every matrix operation in 7.4,
then the canvas-drawn editor, palette, matrix size picker and matrix toolbar in
packages/designer/src/math-editor. Plan first, and split into several sessions.
```

### M6 · Accessibility outputs

```text
Use the build-step and math-chem skills. Read sections 7.6 and 8. Implement MathML export, spoken text,
the hidden live region and MathML mirror, and Formula structure elements with alternative text in tagged
PDFs. Snapshot-test speech for the parser corpus. Plan first.
```

---

## 12. Risks and open decisions

| Item | Notes |
|---|---|
| MATH table access | If harfbuzzjs lacks MATH functions, our own reader adds about a week; decide in M1 |
| Layout fidelity | TeX rules are detailed; compare against KaTeX or MathJax output on the corpus as a visual reference |
| Canonical LaTeX storage | Depends on the round-trip rule holding; property tests are mandatory before M3 |
| Inline formulas in non-Latin text | Baseline alignment inside Hindi or Arabic lines needs dedicated golden tests |
| Multi-line equations | `aligned` and `cases` are a later milestone; decide priority from customer demand |
| Structural chemistry drawings | Out of scope; revisit with Ketcher if education customers ask |
| Default math font | STIX Two Math proposed; confirm after visual review with sample question papers |

---

## 13. References

- TeXbook, Appendix G (math layout rules) by Donald Knuth.
- OpenType MATH table specification (Microsoft Typography documentation).
- MathLive (MIT): editing behaviour and keyboard ideas.
- KaTeX (MIT) and MathJax (Apache 2.0): LaTeX coverage and visual comparison; MathJax mhchem extension for chemistry syntax.
- mhchem documentation for `\ce{}` syntax.
- STIX Two, Noto Sans Math, Fira Math, Latin Modern Math fonts.
- Prototype: `docs/prototypes/formula-editor-prototype.html` (https://claude.ai/artifact/RNfZtR9RW5SpwYYLiSD8MC).

---

## 14. Complete editor scope (v2 additions)

Everything a WIRIS-level editor needs, grouped. Items marked **(P)** are shown in the prototype.

### 14.1 Structures

| Feature | LaTeX | Notes |
|---|---|---|
| Aligned multi-line equations **(P)** | `\begin{aligned} … & = … \\ … \end{aligned}` | Lines align on `&`; Enter adds a line; editor starts with one line |
| Equation numbering and references | `\tag{3}`, automatic numbers | Numbers on display formulas; cross-references from text runs (`ref`) |
| Accents **(P)** | `\hat \bar \overline \vec \dot \ddot \tilde`, `\widehat`, `\overrightarrow` | Accent centred over its body; wraps a selection |
| Over and under braces | `\overbrace{…}^{…}`, `\underbrace{…}_{…}` | Label slot above or below |
| Binomials | `\binom{n}{k}` | Like a fraction without a bar, in brackets |
| Continued fractions | nested `\frac`, `\cfrac` | Display-size numerators |
| Long division and arithmetic layouts | custom environment | Primary-school worksheets; plugin later |
| Stacked relations | `\overset`, `\underset`, `\stackrel` | For definitions and limits |
| Cancel marks | `\cancel{…}` | Simplification steps in teaching |

### 14.2 Symbols

Complete arrow and relation sets (⇒ ⇔ ↦ ≅ ≈ ≡ ∝ ⊂ ⊆ ∈ ∉), set theory and logic (∀ ∃ ¬ ∧ ∨ ∅ ℕ ℤ ℚ ℝ ℂ via `\mathbb`), geometry (∠ ∥ ⊥ △ ° and arcs), and **units** with correct upright type and spacing (`\,\mathrm{m/s^2}`, kJ·mol⁻¹), plus a units palette.

### 14.3 Calculus and analysis

Templates for derivatives (dy/dx, d²y/dx², partial ∂f/∂x), multiple and contour integrals with limits (∬, ∭, ∮), limits with subscripts (lim x→0), vectors and matrices in bold or with arrows, norms ‖x‖, and absolute values.

### 14.4 Chemistry

| Feature | Input | Notes |
|---|---|---|
| Reaction conditions on arrows **(P)** | `->[above][below]`, `<=>[Fe][450 °C]` | Arrow stretches to fit the longer condition |
| Gas and precipitate marks **(P)** | `↑`, `↓` (mhchem `^`, `v`) | |
| Electron configurations **(P)** | `1s^2 2s^2 2p^6` | Orbital superscripts; noble-gas cores `[Ne] 3s^2` |
| Oxidation states **(P)** | `Fe^{III}` | Roman numerals as superscripts |
| Periodic table picker **(P)** | palette | Click to insert; later shows names, masses and groups |
| Equilibrium constants | `K_c = \frac{[NH3]^2}{[N2][H2]^3}` | Math mode with chemistry formulas inside |
| Ionic and net ionic equations | `\ce{…}` | Charges and states throughout |
| Drawn structures | Ketcher, later | Rings and bonds as a separate block plugin |

### 14.5 Editing

- **Select part of a formula (P):** Shift with arrows, Home or End within the current box; selection highlighted.
- **Wrap the selection (P):** typing `(` `[` `|` or `/`, or choosing √ or an accent, wraps the selection (selection becomes the numerator for `/`).
- **Replace or delete the selection (P):** typing replaces it; Backspace deletes it.
- **Copy and paste parts** as LaTeX and MathML; paste LaTeX, MathML and Word equations (Office Math converted through MathML).
- **Styles:** bold (vectors), upright text, colour and size per part; `\text{…}` for words inside formulas.
- **Templates with data:** placeholders inside formulas, for example `\frac{\data{a}}{\data{b}}`, filled from the payload for question banks and worksheets.

### 14.6 Input

Keyboard and palette now; paste LaTeX, MathML and Word equations in M5; handwriting recognition after launch.

### 14.7 Accessibility

Keyboard navigation announces the current box ("numerator of fraction, empty"); spoken math while editing and for the finished formula; MathML in the accessibility mirror and in tagged PDFs.

### 14.8 Updated milestones

| Milestone | Delivers | Phase |
|---|---|---|
| M0–M2 | Tree, LaTeX, layout, chemistry basics | 2 |
| M3 | Formula blocks and runs from data, validation, API | 3 |
| M4 | Structural editor: structures, matrices, aligned equations, accents, selection and wrapping | 4 |
| M5 | Chemistry editor: conditions, electron configurations, oxidation states, periodic table; LaTeX, MathML and Word paste | 4 |
| M6 | MathML, spoken math, accessible tagging, keyboard announcements | 5 |
| M7 | Equation numbering and references, braces, binomials, cancel marks, units palette, calculus templates, data placeholders | 5 |
| Later | Long division layouts, drawn chemical structures, handwriting | After launch |
