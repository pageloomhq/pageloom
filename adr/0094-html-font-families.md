# 0094. Font families in HTML and print

- Status: accepted
- Date: 2026-12-15

## Context

PR.5 (fonts): the HTML reader used Noto Sans for everything and reported every other `font-family`. Print
callers give fonts as bytes in `resources.fonts`, which PR.2 could only use with a family name given.

## Decision

- `HtmlOptions.fonts` lists the families the caller has fonts for. `font-family` (inherited) takes the first
  family in its list that is there; `sans-serif`, `system-ui` and Noto Sans are the built-in Noto Sans; a list
  with neither is reported and falls back to Noto Sans. Runs in another family carry `marks.font`, and the
  template lists the family as a font (`font-1`, ... in order of first use).
- `@pageloom/pdf` exports `fontFace(bytes)`: the typographic family (name 16, else 1), the OS/2 weight and the
  italic bit, for TrueType and OpenType files; undefined when the file does not say.
- Print names a font of `resources.fonts` from its file where the option leaves the family, weight or style
  out, and offers the printer's and the print's families to `font-family`. Generic `serif` and `monospace`
  need a font given for them for now.

## Consequences

- `@font-face` rules are still reported; fonts come from options (and later the Noto add-on).
- Bold and italic pick the family's faces by weight and style, as the engine does for any family.
