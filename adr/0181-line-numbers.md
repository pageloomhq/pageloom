# 0181. Line numbers beside the body

- Status: accepted
- Date: 2026-12-20

## Context

5.8 lists line numbering: contracts, court filings and drafts for review number their lines in the
left margin, every line or every fifth, starting again on each page or running on.

## Decision

- A section may set `lineNumbers: { every?, restart?, distance? }` (every 1 to 100, default 1;
  restart `page` (default), `section` or `document`; distance from the text to the numbers' right
  edge in points, default 18). Core command `setLineNumbers`.
- After pagination, the engine collects the baselines of each page's body lines (lines side by side in
  columns or cells share one number, keyed to half a point; lines in turned boxes, canvases and notes
  are left out), counts them, and lays out the shown numbers as paragraphs (8 pt, grey, aligned to
  the end) in a box added to the page's underlay. Headers and footers are not numbered.
- Underlays are drawn as artifacts, so the numbers are not read aloud or copied with the text, and
  PDF/UA files stay valid (checked with veraPDF).
- The digits are requested from the document's style before fonts load.
- The studio's Page setup has Line numbers: None, Every line, Every fifth line.

## Consequences

- A number box may stand outside the page if the margin is narrower than `distance` plus the digits.
- Not yet: numbers on the right or outer margin, blank lines counted, numbering of headers.
