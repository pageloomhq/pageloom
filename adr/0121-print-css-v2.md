# 0121. Print CSS v2: named strings, generated content, target counters and leaders

- Status: accepted
- Date: 2026-12-16

## Context

PR.12a (1.0). The print spec lists `string-set` with `string()`, `target-counter()`, `target-text()` and
`leader()` for 1.0. The print-package rule says print CSS maps onto existing engine features, never onto a
separate pagination path.

## Decision

- **Named strings:** `string-set: name content()` is read on h1 to h3 only. A margin box's `string(name)` (and
  `string(name, first)`) becomes the engine's `runningTitle` run for that heading level. A name set on two
  levels, on h4 to h6, or with anything but `content()` is reported, and so is a `string()` that no heading
  sets.
- **Generated content:** selectors may end in `::before`/`::after` (and the legacy one-colon forms). Only
  `content` is used: strings, `attr(x)`, `leader()`, `target-counter(attr(href), page)` and
  `target-text(attr(href))`. Other properties of those rules, and other content values, are reported.
  Generated text takes the element's look.
- **References:** `target-counter` and `target-text` become `ref` runs (`show: 'page'` or `'title'`) to the
  link's `#id`. A reference whose target is not a block of the body, or a title reference to a block that is
  not a heading, is dropped and reported, because the engine refuses those.
- **Leaders:** `leader('.')`/`dotted`, `'-'`, `'_'`/`solid` and `space` become a tab character plus a right
  tab stop at 14,400 pt with that leader, so what follows the leader stands at the line's end.

## Consequences

- A reference shows in the paragraph's look, not the link's colour or underline, because `ref` runs carry no
  marks. Pages that style generated references like their link should set the link's colour to inherit.
- Named strings follow headings only: `string-set` on other elements, `content(before)` and counters in
  strings wait for a model change.
