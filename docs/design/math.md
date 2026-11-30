# Math and chemistry

First-class formulas: TeX-quality layout with OpenType MATH fonts, a WIRIS-style editor, LaTeX from data, LaTeX/MathML/spoken output. Full component spec: `docs/specs/math-chem-design.md`. Prototype: `docs/prototypes/formula-editor-prototype.html`.

| Place | How |
|---|---|
| Own line | `formula` block, optionally numbered |
| In a sentence | `formula` run on the text baseline, any script |
| Tables, headers, footers | Runs or blocks inside cells and headers |
| Design mode | Formula item on a canvas |
| From data | Bound to a payload field holding LaTeX |
| HTML | Elements marked as math (`data-latex`) become formula runs |
| Form-fill | Formula input with live preview |

- **Storage:** canonical LaTeX in templates and payloads; math tree in memory; round-trip rule (parse(serialize(t)) = t; saving twice identical) enforced by property tests.
- **LaTeX subset:** groups and scripts, `\frac`, `\sqrt[n]`, `\left`/`\right`, `\sum \prod \int \oint \iint \lim`, functions, Greek, relations, arrows, sets, logic; `pmatrix bmatrix vmatrix Bmatrix matrix cases`; `\text`, `\mathrm` (normal text engine, any language); `\ce{}`. Later: `aligned`, accents, `\overline`, `\underbrace`. Unknown commands are positioned errors; length and depth capped.
- **Chemistry:** digits after elements subscript, leading digits coefficients, `^` or trailing sign charge, `->` `<=>` `<-` arrows stretching to conditions, `*` hydrate dot, smaller state symbols.
- **Layout:** TeX rules from the MATH table (axis, script shifts, radical gaps, limits), four styles, math italic glyphs, atom spacing incl. unary minus, stretchy delimiters by variants or assembly, matrices on the axis, cases with one brace; inline size and colour from surrounding text. Fonts: STIX Two Math (default), Noto Sans Math, Fira Math, Latin Modern Math.
- **Pages:** never split inside; display formulas keep with their intro paragraph; too wide → shrink to minimum or warn; inline formulas wrap as a unit.
- **Editing:** `/` fraction from preceding atoms, `^` `_`, `(`, `\name` + Space, Tab, arrows; palette; matrix size picker and toolbar (add/remove rows and columns, bracket styles), cases; chemistry mode; paste LaTeX; copy LaTeX/MathML; engine-drawn.
- **Validation and output:** `latex`/`latexChem` rules with positions, unbilled; vector glyphs with Unicode mapping; MathML and spoken text; tagged as formulas.
- **Complete editor scope** (spec section 14): aligned equations, numbering and references, accents, braces, binomials, cancel marks, full symbol sets and units, calculus templates; chemistry conditions on arrows, gas and precipitate marks, electron configurations, oxidation states, periodic table picker, equilibrium constants; selecting and wrapping parts of formulas, styles, data placeholders inside formulas; LaTeX, MathML and Word paste; spoken math while editing.
- **Speed:** cached by LaTeX, font and size; well under 2 ms per formula.

| Milestones | What | Phase |
|---|---|---|
| M0–M2 | Tree and LaTeX, layout, chemistry | 2 |
| M3 | Blocks and runs from data, validation, API | 3 |
| M4–M5 | Structural editor (matrices, aligned, accents, selection wrapping); chemistry editor (conditions, electrons, periodic table); LaTeX/MathML/Word paste | 4 |
| M6 | MathML, spoken text, accessible tagging | 5 |
| M7 | Numbering, braces, binomials, cancel, units, calculus templates, data placeholders | 5 |
