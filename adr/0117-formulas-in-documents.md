# 0117. Formulas in documents: the formula block and formula runs

- Status: accepted
- Date: 2026-12-16

## Context

PR.11a (0.3). Model v2 already has a `formula` block and a `formula` run. Math layout (adr/0115) and
chemistry (adr/0116) set them, but nothing in the document pipeline did. The design says that inline formulas
sit on the text baseline and wrap as one unit, and that display formulas never split.

## Decision

- **Math font:** a new resource request `{ kind: 'math' }`. Where any block makes one, the engine asks the
  provider for fallbacks of the script `Zmth` (ISO 15924, mathematical notation). It takes the first that has
  a MATH table, and the font is embedded with the others. With no such font, the render fails with
  `resource.font_missing`. `PreparedResources.math()` gives it to plugins. Providers list math fonts under
  `Zmth`: the font manifest and the Noto add-on now list Noto Sans Math under both `Zsym` and `Zmth`. No
  `ResourceProvider` method was added.
- **Inline:** `TextContent` runs may carry `formula: { latex, mode }` in place of `￼`. The text service
  lays it out at the run's size in text style, through `layoutFormula`, which is cached per font, size and
  style. The paragraph treats it as an inline object, like a picture, with a depth below the baseline. Lines
  grow to fit it. In `place`, the formula's glyph runs (font `Zmth`) join the line's runs, and its rules join
  the line's strokes. Drawing, canvas, copying lines and the layout cache need no new paths. The layout cache
  key names the math font when the content has formulas.
- **Block:** the `formula` plugin sets display style, centred. The style's `spaceBefore`/`spaceAfter` apply
  (6 pt by default). It is atomic, so it is never divided. When it is too wide, it is set smaller to fit, down
  to half its size. Past that it fails with `render.text`. Its role is `Formula`, and its alternative text is
  its LaTeX until spoken math (PR.11d).
- **Errors:** the new code `math.parse_error` (stage `template`), with the position in the formula's own text.
  The plugin's validate and the shared run code both check. `numbered` is refused (`render.unsupported`).
- The engine's public API adds `layoutFormula`, `formulaProblem`, `formulaLatex`, `mathCommands`, `MATH_SCRIPT`
  and the `MathFont` and `MathBox` types.

## Consequences

- An inline formula's rules are strokes with butt caps. They match the filled rectangles of a display
  formula.
- Display formulas do not keep with the paragraph before them yet. Numbering, references to equations, and
  speech come later (M3 and PR.11d).
- A different math font (the `math.font` print option, or STIX Two Math) only needs a provider that lists it
  under `Zmth`.
