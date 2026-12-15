# 0083. HTML cascade checked against Chromium

- Status: accepted
- Date: 2026-12-15

## Context

Item N1 of the HTML plan: parse and cascade, checked by "computed styles match a reference browser on the
corpus". N0 (ADR 0082) read only type, class and id selectors and literal values.

## Decision

- **Reference check.** `bun run check:html-styles` loads every page of `tests/corpus/html` in Chromium (print
  media), reads `getComputedStyle` for the properties we use, and compares them with `computedStyles(html)`
  from `packages/html`, element by element. It runs in CI after the identity check. Chromium is a reference only.
  Border widths are compared after Chromium's snapping to whole pixels (at least one); we keep the width asked for.
- **Selectors.** Type, class, id, `*`, attribute (`=`, `~=`, `|=`, `^=`, `$=`, `*=`, `i` flag), the four
  combinators, `:first-child`, `:last-child`, `:nth-child()`, `:nth-last-child()`, the `-of-type` forms, `:not()`
  with a selector list (its specificity is its most specific argument's), `:root`, `:empty`. Other pseudo-classes
  and every pseudo-element (`::before` would need generated content) are reported and the rule skipped.
- **Matching budget.** At most 16 compounds a selector and 20,000,000 matching steps a document; past that
  `HtmlError('html.too_complex')`. Descendant and sibling combinators backtrack, so hostile selectors could
  otherwise take exponential time.
- **Values.** `inherit`, `initial` and `unset` for every property we read; custom properties inherit and
  `var()` substitutes them (with fallbacks; at most 256 a element, 32 substitutions a value, 10,000 characters);
  a missing variable makes the declaration invalid and reported. The `font` shorthand gives style, weight,
  size, line height and family; `hsl()` and `hsla()` colours are read.
- **Paragraph styles.** Each paragraph's size, colour and weight become a named style (`html-<n>`, in order of
  first use), so list markers follow the text; runs carry only what differs.
- **Preformatted text** keeps its spaces as no-break spaces, which the engine does not collapse, and tabs reach
  the next multiple of eight. There is no monospace face yet, which is reported.
- **Page break rules** apply only to blocks of the body: a `break-before` on the first block inside a box
  moves to the box, a `break-after` on the last likewise; other cases are reported.

## Consequences

- The corpus has three pages (invoice, letter, report) and all match Chromium's computed styles.
- The invoice golden changed: list markers now take the list's size (10 pt), not 12 pt.
- Layout differences remain for N2: tables share width equally where browsers size columns by content, flex items
  share the row equally, no italic or monospace faces.
