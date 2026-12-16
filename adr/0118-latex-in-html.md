# 0118. LaTeX in HTML

- Status: accepted
- Date: 2026-12-16

## Context

PR.11b (0.3). Print documents written for KaTeX or MathJax mark formulas in two ways: with delimiters in
text, or with elements that carry their LaTeX. The print spec (section 6) asks for both, with
`math.latexDelimiters` on by default.

## Decision

- `@pageloom/html` has a new option, `math: { latexDelimiters }`, which is on by default. The print package
  passes `math.latexDelimiters` to it.
- An element with `data-latex` becomes a formula. An inline element becomes a `formula` run, and its own
  content (the fallback a browser shows) is dropped. A block-level element becomes a `formula` block. A
  heading with `data-latex` keeps its text.
- In text outside `white-space: pre`, these delimiters are read by a plain scan, with no regular
  expressions: `$…$` and `\(…\)` inline, `$$…$$` and `\[…\]` for display. A display formula alone in its
  paragraph becomes a formula block; anywhere else it is set inline. `\$` is a dollar sign.
- `$` follows Pandoc's rule, so prices stay text: no space after the opening `$`, none before the closing
  one, and no digit right after it. Text from data fields (`{{name}}`) is never read as LaTeX.
- Formulas are stored in mode `math` with their LaTeX as written, `\ce{…}` included.
- A formula that cannot be read is reported as unsupported (`html.unsupported`) and shown as its text. The
  print does not fail.
- A text holds at most 500 formulas; past that, the rest stays text.

## Consequences

- KaTeX's `\begin{equation}` environments outside the delimiters, `$` inside `<code>` that is not
  preformatted, and MathJax's `<script type="math/tex">` are not read.
- The `math.font` option still warns as not supported. Today the math font is the first `Zmth` font
  (adr/0117).
