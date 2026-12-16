# 0120. Spoken formulas, the math font option, and keeping display formulas with their text

- Status: accepted
- Date: 2026-12-16

## Context

PR.11d (0.3). The print spec asks for three things: formulas readable in tagged PDFs, a `math.font` option,
and display formulas that keep with the paragraph before them.

## Decision

- **Speech:** `speakMath(tree)` in core follows the prototype's rules. For example "the fraction 1 over n
  squared, end fraction", "the sum from i equals 1 to n of", "a 2 by 2 matrix; row 1: …; end matrix" and
  "2 cases; …; end cases". Chemistry reads elements, counts, charges, states and arrows ("gives", "is in
  equilibrium with"). English only for now.
- **Tagged PDFs:** the formula block is a `Formula` structure element, and its spoken text is the
  alternative text. Inline formulas stay part of their paragraph's text. Their glyphs map to the real Unicode
  math characters, so copied text and reading order still make sense, but they get no `Formula` element of
  their own yet.
- **Math font:** the engine's `RenderOptions.mathFont` names a family. If the resources have it with a
  MATH table, it is used. Otherwise the render warns with `resource.font_missing` and uses the first `Zmth`
  math font. The print package passes `math.font` only when the caller sets it, so the default stays
  "whatever math font the resources list", which is Noto Sans Math today. `math.font` no longer warns as
  not supported.
- **Keeping:** the HTML converter sets `keepWithNext` on a paragraph that is followed by a formula block.
  Templates written by hand set it themselves.

## Consequences

- STIX Two Math, the spec's default, is still not bundled. Asking for it without supplying it gives the
  warning and Noto Sans Math.
- MathML as an associated file (PDF 2.0), inline `Formula` elements, and speech in other languages are
  left for later.
