# 0107. QR codes and barcodes from HTML and data templates

- Status: accepted
- Date: 2026-12-16

## Context

PR.8b: the print spec lists `qr` and `barcode` template helpers. The engine has `qr` and `barcode` blocks
(ADR 0045), but HTML had no way to ask for one, so the helpers warned `print.not_supported`.

## Decision

- **HTML:** `<pageloom-qr value="…" alt="…">` and `<pageloom-barcode value="…" symbology="…" alt="…">`
  become `qr` and `barcode` blocks. Like an image, a code must stand alone on its line (only spaces
  around it); a CSS `width` on the element puts it in a row of that width. Inside a line of text, or with
  no `value`, it is left out and reported in `unsupported`. Symbologies and checks are the block's own
  (`render.symbol` errors at render).
- **Templates:** `{{qr value}}` and `{{barcode value "code128"}}` write that element, the value and
  symbology escaped as attributes; the element itself is not escaped again. A caller's helper of the same
  name wins.
- `amountInWords` still warns `print.not_supported`: the engine's format of that name is not built.

## Consequences

- The `pageloom-` element names are part of the HTML that `@pageloom/html` reads; renaming them later needs
  a deprecation.
- `text-align` does not move a code without a width: codes stand at the start, as blocks do.
- Codes are block-level only; a code inside a sentence needs an inline run, which the engine does not have.
