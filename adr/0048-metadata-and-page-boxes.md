# 0048. Metadata, viewer settings and page boxes

- Status: accepted
- Date: 2026-12-06

## Context

Item 1.8 makes the PDF writer standards-ready (docs/design/engine.md, guarantee 5): a file says what it is, how to
open and print it, and where its pages end. The engine never reads the clock, and output is byte-identical for the
same input.

## Decision

- Metadata is given by the caller, as `metadata` of the render options: `title`, `author`, `subject`, `keywords`,
  `creator`, `language`. The template holds none.
- The Info dictionary and an XMP packet say the same. XMP is not compressed, so readers that scan for it find it.
  The producer is `Pageloom`, whatever the caller says.
- Dates are the generation time, `now`, as both creation and modification date. Without one, the file holds none.
- Strings are checked before anything is written: whole characters, none XML cannot hold, at most 2,048 of them; at
  most 100 keywords; the language a tag of letters, digits and hyphens.
- The catalog names the language (`/Lang`), asks readers to print at the size on the page (`PrintScaling None`), and
  to show the title when there is one.
- Every page has all four page boxes, each the page itself, until bleed and crop marks exist (item 2.1).

## Consequences

- Every PDF changes, as it now holds metadata and boxes. Goldens compare rendered pages and are unchanged.
- XMP and the Info dictionary are not yet enough for PDF/A: output intents and the rest come with that item.
