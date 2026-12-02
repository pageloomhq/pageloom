# 0026. Text in a box of a set height

- Status: accepted
- Date: 2026-12-02

## Context

Item 1.2 sets vertical alignment and auto-shrink. Both need a box with a set height, and none exists yet:
canvas boxes come with item 1.5, exact table rows with 2.4, and model v2 has `valign` on static table cells only.

## Decision

`TextService.layout` takes an optional `TextBox` (`height`, `valign`), so the text engine places the text and no
plugin moves lines itself.

- Line positions are from the top of the box. The returned height stays that of the text alone.
- `valign` is `top` (default), `middle` or `bottom`. It moves lines and never changes where they break.
- Paragraph spacing counts as part of the text.
- Text taller than its box starts at the top and runs out below it.

## Consequences

- No template can ask for this yet. Item 1.5 adds the template settings, which needs a format version bump and
  a migration (adr/0008), and passes them here.
- A plugin learns of overflow by comparing the returned height with its box. Reporting it is not decided here.

## Alternatives considered

- **Adding the model settings now:** the format would be fixed before the canvas that uses it exists.
- **Plugins moving the lines themselves:** each would repeat the rule, and auto-shrink needs the engine anyway.
- **Aligning overflowing text too:** middle and bottom would push its first lines above the box.
