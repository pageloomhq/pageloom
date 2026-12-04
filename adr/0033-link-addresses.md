# 0033. Link addresses and annotations

- Status: proposed
- Date: 2026-12-03

## Context

Marks may link text to an address or to a block. Templates are not trusted. Rendering runs the linter, which
refuses other schemes and unknown block IDs, but the text service and the writer can be used without it. Item 1.8 also lists links, but a link that cannot be clicked cannot be checked.

## Decision

- Item 1.3 writes link annotations, for addresses and for blocks.
- A link to a block leads to the top left of its box where it first appears in the body. Headers, footers and
  repeated rows are not places to link to. A block that the body does not show is an error (`render.link`).
- The writer names destinations by block ID in a name tree written at the end, so links may point forward
  while pages are still written one at a time. It refuses a missing or repeated name.
- Only `https:`, `http:`, `mailto:` and `tel:` are written. The engine and the PDF writer each check this.
  A template with another scheme fails first, with the linter's `lint.unsafe_link`.
- A backslash before the query of an `http` or `https` address is refused: browsers read it as a slash, and
  encoded it can name another host. `render.link` errors give the block that holds the link.
- The engine percent-encodes, as UTF-8, spaces, `"<>\^`{|}` and anything outside ASCII, and keeps `%` as
  written. Control characters, lone surrogates and addresses over 2048 characters are errors (`render.link`).
- Errors never repeat the address. Nothing is fetched.
- A line has one clickable rectangle, as high as the line, for each unbroken stretch of a link. Links have no
  border and no look of their own.
- Ligatures are shaped apart where a link starts or ends before a cased letter, as for underlines (adr/0030).

## Consequences

- Plugins that move line boxes must move their links too.
- Links are not tagged yet.
- International domain names are written percent-encoded, not as punycode, which some readers may not follow.

## Alternatives considered

- **Display list only until 1.8:** nothing could be tried in a reader.
- **Dropping a bad link and keeping its text:** silent, since render warnings do not reach `generatePdf`.
