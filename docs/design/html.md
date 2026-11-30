# HTML to PDF and HTML import

HTML maps onto the v2 block model and goes through the same engine; no browser in production. Detailed plan: `docs/specs/html-to-pdf-plan.md` (milestones N0 to N8).

- **Rendering:** `packages/html` parses with parse5 and css-tree, applies a default stylesheet, cascades supported properties, converts to v2 blocks and runs; then normal layout, pagination and drawing.

| Area | Supported in version 1 |
|---|---|
| Elements | Headings, paragraphs, spans, links, lists, tables, images, div, section, header, footer, figure, inline SVG |
| Layout | block, inline, inline-block, flex, grid, table, list-item; relative and absolute |
| Box model | sizes, margin, padding, borders with radius, box-sizing, gap |
| Text | fonts, sizes, weights, line height, letter spacing, alignment incl. justify, decoration, transform, white-space, direction |
| Colour | colours, background colours and images, linear gradients, opacity |
| Print | `@page` size and margins, page breaks, orphans and widows, page counters, running headers and footers |
| Not supported | JavaScript, animations, 3D transforms, iframes, external resources other than images and fonts |

Every response lists skipped features.

- **HTML templates:** Handlebars-style placeholders (`{{customer.name}}`, `{{#each items}}`, `{{#if paid}}`) evaluated by the safe evaluator, escaped by default; helpers `formatDate`, `formatCurrency`, `amountInWords`, `qr`, `barcode`, `formula`, `image`; versioned, validated and billed like designed templates.
- **HTML import:** the block tree is saved as a draft template; placeholders become fields, repeated rows a bound table, images assets; fidelity report.
- **Later:** a Chromium engine (`engine: "chromium"`) only on demand, isolated with strict limits.
