# 0015. Missing fonts and faces

- Status: proposed
- Date: 2026-12-01

## Context

`docs/design/fonts.md` says a missing bold or italic is warned about, synthetic only if allowed, and a missing
font uses the style's fallback and is listed in the render report. The engine failed on both.

## Decision

`contracts.md` is updated to match.

- A provider gives the nearest face of a family when it lacks the one asked for, and says which face the file
  holds in `FontData.substitute`. It rejects with `resource.font_missing` only when it lacks the family.
  The in-memory provider matches faces as CSS does, style before weight. As a fallback it offers, for each
  family with a file for the script, the files of the family's nearest face. A rejection carries its code as
  `error.code`, or as the engine's own errors do.
- The engine leaves out a style font or fallback family that is missing, if another of them is there.
  Without any, the render fails. Other errors from the provider are not caught.
- A laid-out document has `warnings`, each once and in a fixed order: `resource.face_substituted` for a font
  of a chain that is another face, and `resource.font_missing` for a replaced family.
- No bold or italic is synthesized.
- `generatePdf` still returns only bytes, so it gives no warnings. `layoutDocument` and `writeDocument` do.
  The public API is settled in item 1.11.

## Consequences

- A caller of `generatePdf` is not told that a font was replaced, where the render used to fail.
- Bold text in a family without bold is set in the regular face, and the document says so.
- A provider that gives another face without saying so causes no warning.
- A fallback font may be warned about although no character of the page ends up in it.
- Allowing synthetic faces needs a template option, which does not exist yet.
- The warnings are the first part of the render report (item 1.13).

## Alternatives considered

- **The engine asking for other weights in turn:** many requests, and only the provider knows what it has.
- **Failing as before:** one missing face would stop a whole batch.
