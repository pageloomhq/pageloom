# 0058. Laid-out text kept between documents

- Status: accepted
- Date: 2026-12-06

## Context

Item 1.12 (editor milestone E0) asks for incremental block layout: after one edit, only what changed is laid out again.
`layoutDocument` runs the whole pipeline, and its time goes to setting text. Blocks of one document read shared state
as they are laid out (counted lists, work budgets, page numbers, the context of each block), so a cache of whole blocks
would have to replay that state to give the same errors and limits as a full layout.

## Decision

- **What is kept:** the answers of the text service, `measure` and `layout`. Each is a function of the content (runs,
  resolved styles, links, pictures), the width, the box and the fonts of its styles, and nothing else. Plugins, the
  resolver and the paginator run as before, so every error, limit and side effect is the same.
- **Option:** `RenderOptions.layoutCache`, made by `createLayoutCache({ limit })` (entries, 5,000 by default, least
  recently used dropped). Without it nothing changes. The host decides how long it lives.
- **Key:** the call, the width, the box and the content as JSON, and for each style of the content which fonts the chain
  gives it. A font is known by the parsed font inside it, which the font cache keeps, plus the scripts it stands in
  for; without a font cache every render loads its fonts anew, so nothing is found and nothing wrong is reused.
- **Results are copied** on the way in and on the way out down to a line's lists, so a caller that changes its lines
  does not reach the next document. Glyph runs, links and line maps are shared and are read-only after layout.
- **Proof:** a property test over random edit sequences compares each cached layout with a fresh one (pages, trace,
  warnings and encoded display lists) and checks that a second layout of the same document sets nothing again.

## Consequences

- A paragraph is set again only if its text, style, width or fonts change. On 200 paragraphs of 60 words, one edit
  took 345 ms without the cache and 22 ms with it (median of 7, one machine, test plugins).
- A new script in the document adds a font to every style's chain, so the first layout after it sets all text again.
- The expansion, validation, font loading, plugin calls and pagination still run for the whole document. That is the
  next cost; making it incremental needs the shared state above to be replayed, and is not done.
- Bytes are the same with and without the cache, so goldens are unchanged.
