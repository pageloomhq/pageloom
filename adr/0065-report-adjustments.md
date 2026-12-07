# 0065. What the render report says about keeps and overflow

- Status: accepted
- Date: 2026-12-07

## Context

ADR 0059 left `adjustments` incomplete: it named text shrunk to fit, and said keep rules ignored, images scaled and
text that overflows were "not noticed yet". Items 2.2a to 2.2d made the paginator honour keep rules, which made it
possible to say when it could not. Item 2.2e reports them.

## Decision

`ReportAdjustment` is a union of three kinds, listed by block, then kind, then page, so the order does not depend on how
the layout ran:

- **`text-shrunk`** `{ blockId, scale }`, as before.
- **`text-overflow`** `{ blockId, by }`: text laid out in a box of a given height (`TextService.layout` with a `box`) whose
  height is more than the box's, by `by` points: the most, if the block was laid out more than once. This is so even
  after shrinking to the smallest size allowed, or with no shrinking.
- **`keep-ignored`** `{ blockId, rule, page }`, where `rule` is `keepTogether`, `keepWithNext`, `orphans`, `widows` or
  `minRows`: the paginator went against a rule because no page could honour it. They are:
  - a box that must stay whole, taller than a page, that was divided;
  - a box that must keep the minimum rows or the orphans and widows, divided where it would not;
  - a box that keeps with the next, at the top of a page, with what follows too tall to stand beside it.
  A rule that moved a box to the next page was honoured, so it is not reported. A box divided into several parts is
  reported once, for its first.

`PaginateContext` gains `adjust?(found: KeepIgnored)`, which the engine uses to fill the report; the paginator never
needs it. `KeepIgnored` is the paginator's own shape, and the report's `keep-ignored` adjustment is that shape plus the kind.

## Not reported

Images scaled to fit: nothing scales them. A picture too big for a page is refused (`render.block_too_tall`), not
shrunk, so there is nothing to report until an image option scales them with a warning. Overflow of anything but text
(a table cell, a picture in a frame) is not measured.

## Consequences

- The report stays deterministic and the same with or without the caches (a test checks the keep case).
- The change is additive to `RenderReport`, but a host that switches on `kind` has two more kinds to handle.
