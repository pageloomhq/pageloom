# 0089. Linear gradient fills and text highlights

- Status: accepted
- Date: 2026-12-15

## Context

Item N4 (drawing) of the HTML renderer needs CSS `linear-gradient` backgrounds and inline backgrounds (`mark`,
a `span` with a background). The model has had the paint union (`linear`, `radial`, `pattern`) and the
`highlight` mark since Phase 1, and the display list has linear and radial paints, but the PDF writer, the
canvas and the plugins drew solid colours only, and the engine refused `highlight`. This pulls a slice of X.1
(shadings) forward.

## Decision

- **PDF writer:** a path fill may be a linear or radial gradient of 2 to 64 opaque stops in order from 0 to 1.
  It is written as a shading pattern (type 2 or 3) in page space, with a type 2 function per pair of stops
  joined by a type 3 function, and `Extend` at both ends; stops short of 0 or 1 repeat their colour. Each
  definition is named once (`G1`, `G2`, ... in order of first use) in the shared resource dictionary. Strokes and
  text stay solid; transparent stops are refused.
- **Canvas:** the same gradients with `createLinearGradient` and `createRadialGradient`, in page space.
- **Model meaning of `linear`:** `angle` is in degrees clockwise from the top, as in CSS (180 runs downwards);
  the gradient runs through the box's centre over the length CSS gives it, `|w sin a| + |h cos a|`. Container
  backgrounds and shape fills take solid or linear paints; radial and pattern are still refused there (X.4).
- **Highlight:** the `highlight` mark paints a stroke as tall as the text, from the ascent to the descent of
  its first font at its size, raised or lowered with it. Neighbouring pieces with the same paint join. Lines
  carry them in `LineBox.highlights`, drawn before the line's leaders and glyphs.
- **HTML:** `linear-gradient()` in `background` and `background-image` (angles, `to` a side; `to` a corner is
  taken as 45-degree steps and reported); `mark` is yellow as in browsers; an inline element's background
  highlights its text. Dashed and dotted borders become dashed strokes (three widths long; dots as round caps
  two widths apart).

## Consequences

- New corpus page `ticket.html`. Existing output is unchanged: nothing drew these paints before.
- The canvas check's colour self-test now also tints gradient stops.
- Not yet: rounded corners and opacity (a model change), radial gradients from CSS, gradient strokes and text.
