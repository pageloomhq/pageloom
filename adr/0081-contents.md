# 0081. Contents

- Status: accepted
- Date: 2026-12-10

## Context

Item 2.6e. The model has `toc { levels }` and the engine refused it. Page numbers in body text are found by breaking
the pages again (ADR 0079), and tab stops have dot leaders, so a contents needs no new run type or plugin.

## Decision

- **An engine pass.** `fillContents` (`resolve/contents.ts`) runs after captions and before lists. It replaces each
  `toc` with one paragraph per heading whose level is in `levels`, ids `<toc>.e<n>`. The headings of every section
  are listed in document order, so a contents in one section lists the next sections' headings.
- **An entry** is the heading's text (fields read, marks dropped) as a link to the heading, a tab, and a `ref` run
  showing the page. A right tab stop with a dot leader sits at the section's content width; the indent is 18 pt for
  each level below the first. The paragraphs use the style `toc` when the template defines it.
- **Pages** settle through the reference loop of ADR 0079; an entry's height does not depend on its number.
- **Where it may stand.** In the body of a section only: inside another block it is an error (the right tab needs
  the section's width). In a header, footer or underlay the block is refused as an unknown type.
- **Errors and warnings.** `levels` with no entry is an error. A contents that lists no heading shows nothing and
  adds a warning to the render report.
- Page numbers are plain digits, as in references.

## Consequences

- No change to the model, contract or plugins. A template with no `toc` writes the same bytes as before.
- Entries are not numbered headings: headings have no numbers yet.
