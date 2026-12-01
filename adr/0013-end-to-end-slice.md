# 0013. What the end-to-end slice settled

- Status: accepted; canvas scale rule changed by 0016
- Date: 2026-12-01

## Context

Item 0.11 runs a document through every contract (`contracts.md`, section 9): a heading, a paragraph in
English, Hindi and Arabic, a table bound to data whose header repeats, and "Page X of Y". ADR 0012 expected it
to show where the contracts are silent or fall short. Contracts change only with a record.

## Decision

`contracts.md` is updated to match.

**Engine and plugins**

- The engine validates blocks held inside other blocks and requests their resources; containers do not.
- The engine copies a block's flow options into its box's keep rules. Until the paginator honours them inside
  containers, they are rejected on inner blocks.
- A plugin that sets text requests its own style even when it has no text, as empty text is laid out in it.
- Text that cannot be set, including a word wider than its space, is an error (`render.text`).

**Pagination**

- Even-page headers and footers follow the page's number in the document, because they are for left-hand
  pages. `first` follows the section.
- If a box fits no page as the current one is, but the section's next page has more room and holds it, it
  moves there, leaving a page without body content. Pages after the next are not considered.

**Backends**

- The glyphs of a cluster are next to each other in a run.

**Scope of the slice**

- The engine stacks body blocks itself. Taffy lays out containers from item 1.5.
- Templates that use what is not built are rejected with a catalog code, never rendered without it.

**Checks.** `bun run check:identity` renders the slice and the spikes in Bun and in Chromium and compares the
SHA-256 of every display list and PDF, in CI.

**Canvas comparison (changes ADR 0011).** Small text showed 61 and 68 differing pixels on the slice, as many
in one tile as a wrong glyph gives. Table borders matched exactly; with glyph origins moved onto pixels the
differences vanished, so they come from how each renderer places glyphs between pixels. Both sides are now
drawn at 6 pixels per point instead of 4 and averaged down to 2. The limits are unchanged, and a case may have
several pages.

| Page, at 6 pixels per point | Same page, worst tile | Weakest glyph change caught |
|---|---|---|
| mixed-script | 0 | 6 |
| stack-and-row | 0 | 4 |
| slice, both pages | 1 | 4 |
| drawing | 0 | 21 |

## Consequences

Left open:

- A table column's `cell` content cannot be supported: the engine replaces field runs before the plugin sees
  the block, but these need each row's data. Item 2.4 needs a way to give a plugin or the engine the row.
- A registry holds plugins of different block types only through a type cast.
- Splitting a long table costs time that grows with the square of its length; 32,000 rows took seconds. There
  is no row limit before layout. Items 2.4 and 2.7.
- A heading is not kept with the next block, which the design asks for by default (item 2.2).
- Linked headers and footers, `last` variants and page numbers in the body are rejected (items 2.3, 2.6).
- The canvas check takes about two minutes for five pages.

## Alternatives considered

- **Higher limits for the canvas check:** a wrong glyph would pass.
- **Rounding glyph origins to pixels in the check:** it would compare a page other than the one rendered.
- **8 pixels per point:** no differences at all, but three and a half minutes.
