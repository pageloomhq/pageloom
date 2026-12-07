# 0062. Keeping a box with the next, and headings by default

- Status: accepted
- Date: 2026-12-07

## Context

Item 2.2b: a heading must not stand alone at the foot of a page (`pagination.md`, "Other blocks"). `keepWithNext` was
refused by the paginator. Making headings keep with the next block by default changes pages in existing
documents, so by ADR 0056 it is a profile switch.

## Decision

- **Rule:** a box that keeps with the next stays on a page only if the start of what follows fits beside it. The start
  of the next box is its least allowed part: the whole box if it is whole (`keepTogether`, `allowSplit: false`, no
  breaks), else its first part that keeps the minimum rows, orphans and widows. If the next box also keeps with the
  next, its whole height counts and the rule runs on down the chain. A forced `breakBefore` ends the chain.
- **Done by:** the paginator, before it places a box that fits: it breaks the page first (trace reason
  `keep-with-next`). It moves nothing from the top of a page, where moving would not help, and a box with nothing after
  it is placed as it is. A box too tall to fit whole is divided as before; the rule looks at whole boxes only.
- **Headings:** the switch `keepHeadingsWithNext` in profile 2, alongside `splitParagraphs` (ADR 0061). Profile 2 has not
  been released, so one profile holds both. A heading's own `keepWithNext: false` overrides it.
- **Only top-level boxes:** the rule applies to the boxes the paginator places, not to children inside a stack or a table.

## Consequences

- A chain taller than a page is not kept; it is placed from the top of a page and divides as its parts allow. The render
  report does not yet say so (2.2e), nor when a keep-together box taller than a page had to be divided.
- Profile 1 renders as before.
