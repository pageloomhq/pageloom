# Redaction

One template can make a full PDF and a redacted copy of the same document. Mark the text to hide
with a label, then ask for that label when you generate.

## Mark the text

In the studio, select the text or field and pick a label from the **Redaction** menu (the crossed-out
eye) in the format bar. In template JSON, the label is a mark on a text or field run:

```json
{ "r": "field", "path": "employee.bankAccount", "marks": { "redact": "pii" } }
```

A label uses lowercase letters, digits and dashes, such as `pii`, `pay` or `medical`.

## Generate a redacted copy

Send the labels to hide with `redact`:

```json
{ "data": { "employee": { "bankAccount": "DE89 3704 0044 0532 0130 00" } }, "redact": ["pii"] }
```

`["*"]` hides every label. Without `redact`, the text shows as it is.

## What you get

- A black bar stands where the text was. None of the text is written to the PDF, so it cannot be
  copied, searched or read by a screen reader.
- The bar is as wide as the hidden text, so the page looks exactly like the full copy.
- A link on hidden text is dropped. Bookmarks and cross-references show `[redacted]`.
- Barcodes, QR codes, charts and form fields that read the data directly are not redacted. Leave
  such values out of the data for the redacted copy.
