# 0070. Running titles

- Status: accepted
- Date: 2026-12-08

## Context

Item 2.3 asks for running titles: a header or footer showing "the last heading of a level started on or before the
page". The model had `{ r: 'runningTitle', level: 1 | 2 | 3 }`, which the engine refused. A header or footer was laid
out for each page with that page's numbers only (`RunningBox.layout(numbers)`).

## Decision

- **Contract:** `RunningBox.layout` takes a `RunningPage`, `{ numbers, titles }`, where `titles` gives, for each level
  from 1 to 3, the text of the last heading of that level that started on or before the page. Underlays and overlays
  get the same. `RunValues.numbers` becomes `RunValues.page`.
- **Which headings:** `heading` blocks of levels 1 to 3 (no level is 1) in the body, wherever they stand (also inside
  stacks, rows and tables), counted through the whole document, across sections. A level has no title until its first
  heading, and the run shows nothing. A heading of one level does not clear the others. Headings in headers and footers
  do not count.
- **Text:** the heading's text runs, after fields are filled; pictures and other runs add nothing.
- **Measuring:** before breaking, a running title is measured as the longest heading of its level, by characters. If a
  page's real title makes its header or footer taller, the pages are broken again (ADR 0066). The fonts are chosen
  for every heading of the level, so any of them can be shown.
- Running titles in the body are `render.unsupported`, like page numbers there.

## Consequences

- Templates without running titles do not read their headings again, and render as before.
- A header that shows a very long heading takes the room that heading needs on every page. The editor warns of a
  header taller than 40% of the page (`pagination.md`); the engine does not.
- "Started on or before" means a page whose headings include a new one shows it, even if the page begins with an
  earlier section. A first-on-page title, as some books use, would need another run option.
