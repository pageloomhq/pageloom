# 0161. The design check over the laid-out document

- Status: accepted
- Date: 2026-12-20

## Context

Build item 4.15 asks for the design check of `docs/specs/design-check.md`: contrast, text size, picture
resolution, page edges, overlapping text, too many fonts, alternative text, empty placeholders and shrunk text,
with "rules [that] are pure functions over the laid-out document (layout tree and display list), so they are
identical in the studio, API and MCP", thresholds a workspace can tune, errors that block publishing and
results in the render report. The linter (`@pageloom/core`) reads only the template, and core may not depend on
the display list, so it cannot measure what is drawn. A display list command does not say which block drew it.
The image block had no way to say a picture is decorative.

## Decision

- The rules live in the engine (`src/check/`) and run inside `layoutDocument` when `RenderOptions.designCheck`
  is given; the results are `report.design` (`DesignIssue[]`: code `design.<rule>`, severity, block, page, a
  rectangle on the page in points, the measured value, the threshold, a message and a fix). Without the option
  nothing changes, so renders cost nothing more. The codes are in the core error catalog.
- `drawPage` takes an optional `owner` hook that is told, for each command, the block whose box drew it. The
  check walks each display list with its transforms, opacity and clips: text is measured by the ink of its
  glyphs (outline bounding boxes of the loaded fonts), and the background of a glyph is what was painted
  under it before, over a white page: solid fills, gradients sampled where the glyph stands, and pictures
  sampled from decoded pixels a host may pass (`pixels`); without them, and over a page of an uploaded PDF,
  the contrast of that text is not judged. Contrast is WCAG 2's; large text is 18 pt, or 14 pt at a weight
  of 700 or more (read from the font's OS/2 table). The fix names the nearest text colour with enough contrast.
- Overlap is between the text ink of the items of a canvas (design mode). Too many fonts counts the families
  and faces the template's text asks for, so fallback, math and emoji fonts do not count. Placeholders are
  fields whose text is empty (missing data is already an error) and empty text boxes on a canvas.
- Settings: `medium` (`document`, the default; `print`, the default when the document has a bleed or crop
  marks: 300/200 dpi; `screen`: 9 pt text), `off` (rules not run) and thresholds per rule. A workspace keeps
  them in `workspace_settings.design_check` (jsonb), read by anyone, set by owners and admins
  (`GET`/`PUT /v1/workspaces/:w/design-check`, audited as `workspace.design_check_changed`).
- `POST .../templates/:t/check` lints the draft and lays it out with its sample data and the workspace's fonts
  and pictures, returning the lint issues, the design results and why it could not be laid out, if so. It is
  free. Publishing runs the same check outside its transaction and refuses design errors with
  `TEMPLATE_NOT_PUBLISHABLE`; a draft that changed meanwhile is `DRAFT_CHANGED`. A draft its sample data
  cannot lay out is not judged, so publishing does not newly depend on sample data.
- `alt: ""` marks a picture as decorative, as in HTML: the linter and the check no longer ask for a
  description; a missing or blank one still warns.

## Consequences

- The studio, the API and (later) MCP `check` share one implementation; templates as code can run it in the
  build. CJK text is checked like any other, but no CJK font is bundled (adr/0016), so it is not tested.
- Publishing takes one layout more. Text on pictures is judged only where the host decodes them (the studio
  does; the API does not yet). Colours outside the print gamut wait for CMYK work.
