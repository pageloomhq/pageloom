# 0052. Attachments

- Status: accepted
- Date: 2026-12-06

## Context

Item 1.8 asks for an attachment hook. E-invoices (Factur-X, ZUGFeRD) and PDF/A-3 carry an XML file inside the PDF.
What such a file means, and whether a file conforms, is not for the writer to decide.

## Decision

- `attachments` is an option of the writer and of the render options: a list of `{ name, data, mime }`, each with an
  optional `description`, `relationship` (`Data`, `Source`, `Alternative`, `Supplement` or `Unspecified`, the
  default) and `modified`.
- Each is an embedded file, which is compressed like any stream, and a file specification with `F` (the name in
  ASCII, other characters as `_`), `UF` (the whole name), `EF`, `AFRelationship` and `Desc`. The catalog lists them in
  the `EmbeddedFiles` names, by the bytes of their names, and in `AF`.
- Checked before anything is written: at most 100 files, 20 MB each and 100 MB together; a name of 1 to 255
  characters without a path separator, a control, format or separator character (which includes those that turn
  the order of what is shown), or any of `:*?"<>|`; not `.` or `..`, not ending in a dot or a space, not the name
  of a Windows device such as `CON` or `LPT1`, with or without an extension; no two names alike without regard to
  case or to accents written two ways; a media type of `type/subtype`, each beginning with a letter or a digit.
  The list is copied when the writer is made and checked again before the file is finished.
- Nothing reads the clock: an attachment has a date only if the caller gives one.
- `bun run generate` takes `--attach <file>`, repeatable, under the file's own name and the type its extension says.

## Consequences

- No checksum is written (it would need MD5), so readers verify nothing about a file.
- The PDF is not PDF/A-3 or Factur-X by this: that needs its output intent, metadata and the invoice's XML too.
- A file is held as given until the file is finished.
