# 0119. MathML Core through the math tree

- Status: accepted
- Date: 2026-12-16

## Context

PR.11c (0.3). Print documents carry `<math>` elements. Formulas are stored as canonical LaTeX (adr/0114),
so MathML needs a way into that.

## Decision

- `@pageloom/html` reads `<math>` into the math tree and serializes it to canonical LaTeX. It becomes a
  `formula` run, or a `formula` block when `display="block"` stands alone in its paragraph or as a block. No
  second layout path is added.
- Supported: `mi` (one letter italic; `mathvariant="normal"` upright; function names as functions;
  longer names upright), `mn`, `mo` (∑ ∏ ∫ ∮ ∬ and `lim` as big operators), `mtext`, `ms`, `mspace` (to
  the nearest TeX space), `mrow`, `mstyle`, `mpadded`, `mphantom`, `menclose` (content only), `semantics`,
  `mfrac`, `msqrt`, `mroot`, `msub`, `msup`, `msubsup`, `munder`/`mover`/`munderover` on big operators,
  `mmultiscripts` after the base, and `mtable`/`mtr`/`mtd`.
- Characters with a LaTeX command are stored as that command, `α` as `\alpha` and `≤` as `\leq`. The engine
  gives the lookup (`mathSymbolName`), built from the same tables layout draws with. `−` is stored as `-`.
- An opening bracket at the start of a row, with a grid, fraction or root inside, becomes a growing
  delimiter. `{` with no closing bracket opens cases.
- A `semantics` element with an `application/x-tex` or `text/x-latex` annotation uses the author's LaTeX.
- Outside the subset (accents with `mover`, prescripts, fractions without a bar, unknown elements and ASCII
  symbols the parser reserves): reported as `MathML: …` and shown as the element's text, never a failure.
  Depth is limited to 64.

## Consequences

- MathML attributes that change layout (`displaystyle`, `scriptlevel`, `lspace`, `rspace`, `stretchy`,
  `mathsize`, colours) are ignored. Formulas take the text's size and colour.
- Accents (`\hat`, `\overline`) need the parser and layout to support them first. When they do, `mover`
  maps onto them.
