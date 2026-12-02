# 0027. No shaping cache yet

- Status: accepted
- Date: 2026-12-02

## Context

`docs/design/engine.md` lists a shaping cache among the fixes for complex scripts and large tables. Item 1.2 was to
build one only if measurements justified it. The bar, set before measuring, needed both of these on a typical page
or a long table: shaping takes at least 30% of layout time, and a cache cuts total render time by at least 20%.

## Decision

No shaping cache for now.

`bun run bench:text` gave this on an i5-8265U with Bun 1.4.5 (numbers in `bench/text-baseline.json`):

| Scenario | Total | Layout | Shaping, share of layout | Most a cache could save, share of total |
|---|---|---|---|---|
| Typical page | 72–89 ms | 9–13 ms | about 25% | about 1% in one document, 3% across documents |
| 500-row table | 295–360 ms | 140–180 ms | about 29% | about 11% |

- Ranges cover several runs. The saving is the time spent shaping text that had been shaped before, so it is a
  ceiling that ignores what a cache costs. No prototype was built.
- The script times HarfBuzz and its buffers. The shares here are scaled by about 1.4 for the rest of
  `shapeGlyphs`, from one run with temporary timing inside it.

## Consequences

- **Long tables are the case to look at again.** Most of their shaping repeats. Against layout time alone the
  ceiling is about 23%, close to the bar; it is total render time that keeps it far below.
- On the typical page, writing the PDF takes several times as long as layout. Speed work should start there.
- A box that shrinks shapes its whole text again at every size it tries (36 ms against 4 ms for 120 words). About
  a fifth of that is repeated HarfBuzz work, which could be reused within one search without a shared cache.
- Measure again when the writer is much faster, when documents render in batches that share their text, or when the
  editor lays text out as the user types.

## Alternatives considered

- **A bounded cache shared by all documents:** it saves little more than one kept per document, holds users' text
  between requests, and adds memory beside HarfBuzz objects that are already freed late (adr/0018).
- **A cache for table cells only:** the best candidate, but its ceiling is still about a tenth of the table's total.
