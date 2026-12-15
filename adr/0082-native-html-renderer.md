# 0082. Native HTML renderer: HTML to v2 blocks

- Status: accepted
- Date: 2026-12-15

## Context

Item N0 of the HTML plan (`docs/specs/html-to-pdf-plan.md`), step 4 of the print-first track. N0 asks for Taffy
in WebAssembly with our text engine, one corpus page rendered end to end, a comparison with litehtml and Blitz,
and a decision on an interim engine. Taffy already runs in Bun and the browser and measures through our text
engine (ADR 0010), so the open question was how HTML reaches it.

## Decision

- **HTML becomes template model v2**, as `docs/design/html.md` says: `packages/html` exports
  `htmlToTemplate(html)`, which returns a template and the sorted list of what it skipped. Layout, pagination,
  text, tables and drawing are the engine's: there is no second layout path, and Taffy stays behind the engine.
- **Parsing:** parse5 8.1.1 for HTML; css-tree 3.2.1 for CSS, through `css-tree/parser` only, because the
  package root loads its data with Node's `module`. Values (lengths, colours, keywords) are read by hand, with
  no regular expression on user input.
- **Cascade:** a default style sheet like a browser's (kept to what we support), author style elements, then
  the `style` attribute; `!important` from authors wins. Selectors: type, class, id, `*`, descendant and child.
  Other selectors, at-rules and media other than `print`, `all` and `screen` are skipped and reported. `@page`
  sets size and margins (default A4, 2 cm), and the body's margins (8 px by default) add to them.
- **Mapping:** block elements with only inline content become paragraphs or headings; boxes with padding,
  background or border become stacks; `display: flex` becomes a row (child `width` gives its width, else `fill`);
  lists become list paragraphs (levels 0 to 5); tables become static tables with header rows from `thead`, spans
  as `null` places, and a zero-width border on every side CSS does not draw. Vertical margins between neighbours
  collapse to the larger; other margins become paragraph spacing and indents, or padding of a wrapping stack.
- **Differences carried by the converter:** CSS line height is a multiple of the font size and ours of the
  font's line, so it is divided by 1.362 (Noto Sans); table cells keep 4 pt inside, so CSS cell padding gives
  only what is left, and less than 4 pt is reported.
- **Limits:** 2,000,000 characters of HTML, 500,000 of CSS, 50,000 elements, 64 levels, 10,000 rules; past
  them `HtmlError` (`html.too_large`, `html.too_deep`) before any layout. Scripts, `on*` attributes and links
  other than `https:`, `http:`, `mailto:` and `#id` are dropped and reported.
- **No interim engine.** There is no API yet (Phase 3), so nobody waits for HTML to PDF; WeasyPrint is not run.

## Comparison (from the projects' pages, not built here)

| | litehtml | Blitz | Ours |
|---|---|---|---|
| Language, size | C++; needs an Emscripten build and a JavaScript binding | Rust; Stylo, Taffy and Parley in one large WebAssembly module | TypeScript, two small JavaScript packages |
| Text | Calls back to measure and draw each word: possible, but one crossing per word | Shapes with its own text stack (Parley): breaks "one engine, one truth" | Our text engine |
| CSS | CSS 2.1, some flexbox, no grid | Full Stylo cascade, flexbox and grid via Taffy | The subset in the plan, grown per milestone |
| Print | No pagination | No pagination | The engine's paginator, tables across pages, headers and footers |
| Maturity | Stable, small community | Pre-1.0, moving fast | Ours to keep |

Neither gives pagination or our text, which are most of the work, so both would sit beside the engine rather
than replace any of it.

## Consequences

- The corpus invoice (`tests/corpus/html/invoice.html`, golden `html-invoice`) renders end to end. Compared
  with Chromium's print: flex items share the width equally (`space-between` is reported), unsized table columns
  share it equally, and there is no italic, since the built-in fonts have no italic faces.
- `lang` on `html` is reported, not used: a language on a named style is not requested from the fonts
  (`engine/src/resolve/fonts.ts:245` throws `resource.font_missing`). To fix in the engine.
- Not yet: images and inline SVG, `inline-block`, floats and positioning, `font` shorthand, border styles
  other than solid, other font families, `col` widths, running headers and footers
  (N3), tagged structure (N4). Each is reported when met.
- Templates from HTML go through validation like any other; the converter's output is tested to validate.

## Alternatives considered

- **Taffy over our own box tree** (the plan's first idea): duplicates what the engine already does with stacks,
  rows and grids, and would need its own pagination.
- **litehtml or Blitz:** see the table.
- **WeasyPrint as an interim service:** a Python service to run and secure, for customers we do not have yet.
