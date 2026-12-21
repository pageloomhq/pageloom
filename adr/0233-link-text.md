# 0233. Links read by their visible text

- Status: accepted
- Date: 2026-12-21

## Context

PDF/UA asks every link annotation for an alternate description. Since adr/0174 we wrote its URL
(or the block id it jumps to) as `/Contents`, so a screen reader said "https colon slash slash..."
instead of the words the reader sees.

## Decision

- The engine collects, for each run of adjacent spans of a paragraph with the same link, the visible
  text they show: inline pictures and redacted text are left out, and line breaks, tabs and runs of
  spaces read as one space. Every stretch of the link (one per line) carries that whole text.
- The display list's `link` command gets an optional `text` in binary format version 9, the
  version radio groups (adr/0231) introduced, which no release has written yet.
- The PDF writer writes `text` as the annotation's `/Contents` when it is not blank, else the URL or
  block id as before. The checker validates the text as any other text string.
- Redaction (adr/0216) already drops the link of hidden text, so a link around hidden text splits
  in two, each side saying only its own words; hidden words never reach `/Contents`.

## Consequences

- Links in canvas frames, tables and other blocks that do not go through paragraph layout keep
  saying their target.
- The visible text of a link never changes how the page looks; output for pages without links is
  unchanged.
