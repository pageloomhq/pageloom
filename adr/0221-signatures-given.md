# 0221. Signatures given, drawn from the data

- Status: accepted
- Date: 2026-12-21

## Context

The e-signature workflow (Phase 7) collects signatures from people and puts them into the document.
A signature block (adr/0176) so far always made an empty PDF signature field. The engine needs a way
to draw a signature that was given, deterministically and without a browser.

## Decision

- The data at a signature block's `field` may hold a signature given:
  `{ signedBy, signedAt?, typed? , strokes? }`, where `typed` is the signer's typed name and `strokes`
  are what they drew: at most 100 strokes and 5000 points in all, each stroke a list of x, y pairs
  from 0 to 1 across a pad three times as wide as it is tall. One of `typed` or `strokes` is needed.
- Such a block draws a line to sign on, the typed name (up to twice the text size, fitted to the box)
  or the strokes (as a path, fitted in the room above the caption), and a caption "Signed by NAME ·
  WHEN" in small grey text. It makes no fillable field.
- Strokes are vector paths, not pictures: the same data gives the same bytes, and nothing is fetched
  or decoded. Bad strokes are `render.form_field` errors.
- Anything else at the path (nothing, a string) leaves the empty signature field as before.

## Consequences

- The workflow (signing requests, links for signers, the audit trail) only has to put the given
  signatures into the data and render the version again.
- The caption is English, as engine messages are.
- A cryptographic seal is separate: the existing PAdES signing (adr/0177) can sign the final file.
