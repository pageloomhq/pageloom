# 0216. Redaction of marked text

- Status: accepted
- Date: 2026-12-21

## Context

Redaction is planned for after launch (docs/design/model.md, "Planned extensions"). The common need
is one template that makes both a full PDF and a redacted copy of the same document: a payslip for
the employee and a copy for an auditor without the bank account, or a report without personal
details. A black box drawn over text is not redaction: the text is still in the file and can be
copied out. Redacting PDFs people upload needs content-stream rewriting and is a separate item.

## Decision

- Model: a run mark `redact: "<label>"` on text and field runs, with a label of lowercase letters,
  digits and dashes (up to 40), such as `pii`. Only run marks: a named style cannot carry it, because
  bookmarks and references read runs, not styles, and would show text a style hid.
- Render option `redact: string[]` (engine `RenderOptions`, API `redact` on generate; `*` is every
  label). Core `redactTemplate` runs before translation and layout and keeps only the marks of the
  labels asked for, so a render without labels shows every text as it is.
- Engine: a style with a `redact` mark resolves to `redacted: true` (contracts/text.ts). Its text
  is shaped and measured as usual, so the page is laid out exactly as without redaction, but no glyph
  is written: a black bar from the ascent to the descent stands in its place. Underline, strike and
  link go with the text. Bookmarks, references, contents entries and running titles show `[redacted]`.
- Studio: a Redaction menu in the format bar sets or clears the label on the selected text
  (offering `pii`, `confidential` and the labels the template uses).

## Consequences

- The bar keeps the width of the hidden text, which tells its length. This is what keeps the layout
  identical; a fixed-width bar would move every line after it.
- Text outside runs is not covered: barcodes, QR codes, charts, form-field values and alt text that
  read the data directly. Those need their own redaction rule if asked for.
- Redacting uploaded PDFs (removing text under an area) is a later item on the PDF tools.
