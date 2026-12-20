# 0176. Fillable form fields

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.7 asks for fillable fields (feature backlog #9: generated PDFs the recipient types into
later). The model already had `{ t: 'formField' | 'signature', kind?, field }` (the pdfme importer
makes them), but no plugin rendered them. A field must print and show its starting value, work in
PDF/A and PDF/UA files, and never need the reader to draw text in an archival file.

## Decision

- **Model (additive).** `formField` and `signature` gain optional `label`, `options`, `width`,
  `height`, `required`, `readOnly`, `maxLength`, `fontSize`. `kind` is `text` (default),
  `multiline`, `checkbox` or `choice`. `field` is the data path the field starts from and, with dots
  as `_`, its PDF name. Radio groups are not made yet.
- **Plugins** `formField` and `signature`: an atomic box (never split) with a grey border drawn as
  decoration; the starting value is read from the data (missing data leaves the field empty) and laid
  out by the text engine in the template's fonts, one line or wrapped for `multiline`.
- **Display list** command `field` `{ rect, field: { name, kind, value, checked, options, label,
  required, readOnly, maxLength, fontSize, lines } }`, in page space like a link and refused under a
  transform. `lines` are the laid-out value. Format version 7.
- **PDF writer.** Each field is one widget annotation that is also the field (`/FT /Tx`, `/Btn`, `/Ch`
  combo, `/Sig`), listed in the catalog's `/AcroForm` with Helvetica as the default text for what the
  reader types. Appearances: the value's glyph runs drawn with the document's embedded fonts (so any
  script prints and PDF/A holds), a tick drawn as a path for check boxes, nothing for empty fields.
  A value with no laid-out lines sets `/NeedAppearances`, which PDF/A refuses. Repeated names get
  `_2`, `_3`. Tagged files put each widget in a `Form` element with an `OBJR`, in the innermost
  element that is not an artifact; `/TU` carries the label.
- **Studio.** Add panel: Form field and Signature (was "later"); Properties: data field, label, kind,
  choices, required, read only.
- **Checked** with veraPDF: PDF/UA-1 and PDF/A-2b pass with text, multiline, check box, choice and
  signature fields, including a Greek value.

## Consequences

- No radio groups, date pickers, calculations or JavaScript; no field formatting (AFNumber).
- HTML `<input>`, `<textarea>` and `<select>` are not imported as fields yet.
- The writer's own signing (`signPdf`) adds a new signature field; filling an existing empty
  signature field is a follow-up for 5.7c.
- A field inside a rotated canvas item is refused by the writer.
