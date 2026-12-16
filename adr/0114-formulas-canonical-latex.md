# 0114. Formulas are stored as canonical LaTeX

- Status: accepted
- Date: 2026-12-16

## Context

2.11 M0 (docs/specs/math-chem-design.md, sections 3 and 4). Formulas need a stored form that people,
payloads and diffs can read, and a tree that layout and the editor work on.

## Decision

- Templates and payloads store formulas as canonical LaTeX; `@pageloom/core` parses it into a math tree
  (`packages/core/src/math`). The round-trip rule holds: `parse(serialize(t))` equals `t`, and serializing
  again gives the same text, checked by fast-check over random trees of every node type and by a corpus of
  119 real formulas.
- Tree: the spec's nodes, plus what the subset needs to round-trip: `frac.style` for `\dfrac`/`\tfrac`,
  `text.font: 'rm'` for `\mathrm`, and a `space` node for `\, \: \; \! \quad \qquad`. `\|` reads as the
  symbol `Vert`. Groups are flattened into their row; scripts are their own nodes after their base.
- Big operators keep their limits in `lower` and `upper` rows (empty for none). A script right after an
  operator is read as a limit, so the serializer writes both limits (`_{}^{}`) before a following script.
- Canonical text: braces on scripts unless one plain character; arguments of `\frac`, `\sqrt` and `\text`
  always braced; a space after a control word before a letter; `\left( x \right)`; matrices as
  `\begin{pmatrix} a & b \\ c & d \end{pmatrix}` with empty cells as `{}`; `\ce{…}` kept as written.
- Parser: recursive descent, no regular expressions; whitespace is skipped before every stop check; errors
  have a position and a plain message and nothing is thrown out of `parseLatex`. Limits: 10,000 characters,
  nesting 64, grids 50 × 50. Unknown commands and characters LaTeX reserves are positioned errors.

## Consequences

- Accents, `aligned`, `array` and `\underbrace` are not in the subset yet (later milestones) and are errors.
- `\ce{}` is not checked until M2's tokenizer.
