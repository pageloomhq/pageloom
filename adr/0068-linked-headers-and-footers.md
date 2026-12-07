# 0068. Linked headers and footers

- Status: accepted
- Date: 2026-12-07

## Context

`Section.linkToPrevious` (default true) says a section's headers and footers come from the section before it, as
"Link to previous" does in word processors. The engine refused any linked section that would have taken something,
until item 2.3.

## Decision

- A linked section takes, for its header and its footer separately, each variant (`default`, `first`, `even`, `last`)
  that it does not set from the section before it. A variant it sets wins, and setting one to `null` is setting it: it
  stops that variant from being taken. What a section takes it passes on, so a chain of linked sections shares one set.
- `linkToPrevious: false` takes nothing; the section has only what it sets. The first section takes nothing.
- "The section before" is the one before it in the template, whether or not its `when` shows it in this document. What a
  section takes is so decided by the template, not by the data, and a hidden section still passes its variants on.
- Underlays and overlays are not linked: each section has its own.

## Consequences

- Templates that were refused now render; no output that rendered before changes.
- The same header blocks may stand in several sections, laid out at each section's width.
