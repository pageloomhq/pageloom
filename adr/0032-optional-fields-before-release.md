# 0032. Optional fields before the first release

- Status: accepted
- Date: 2026-12-03

## Context

adr/0002 asks for a migration with every format change. Paragraph `hyphenate` was added as an optional field
with the version left at 2 (adr/0025), and marks now need the same field. No version of the format has been
released.

## Decision

- Until the first release, a new optional field keeps `formatVersion` 2 and needs no migration, if documents
  without it mean what they meant before. This narrows adr/0002.
- Any other change of shape still needs a new version and a migration, and so does every change after release.
- Marks gain `hyphenate`. A word follows the mark of the run it starts in (adr/0025); without one, its
  paragraph. This replaces the sentence in adr/0025 that marks have no `hyphenate`.

## Consequences

- Templates saved before the field existed stay valid and set the same lines.
- A build from before the field rejects a document that uses it.

## Alternatives considered

- **Version 3 with a migration:** much work for a field no released reader is without.
- **Paragraph hyphenation only:** a single word, such as a brand name, could not be kept whole.
