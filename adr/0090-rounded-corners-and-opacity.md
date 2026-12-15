# 0090. Rounded corners and opacity for containers and shapes

- Status: accepted
- Date: 2026-12-15

## Context

N4 (drawing) of the HTML renderer needs CSS `border-radius` and `opacity`. The model had `cornerRadius` and
`opacity` on images only; containers and shapes had neither. Akhil chose to add them to the model (decision of
2026-12-15) rather than close N4 without them.

## Decision

- **Model:** `stack`, `row` and `grid` take `cornerRadius` (points) and `opacity` (0 to 1); `shape` takes the
  same, and `cornerRadius` only for `rect`. Both are optional with no default, so existing templates and their
  canonical JSON do not change.
- **Corners:** one radius for all four corners, at most half the box's shorter side. A rounded container's
  background follows the corners; its border must be the same on every side (or absent) and is drawn as one
  rounded line centred half its width inside the edge, its corner half a line smaller. Other borders with a
  radius are refused. A container split over pages rounds every part (as `box-decoration-break: clone`).
- **Opacity:** `LayoutBox.opacity` (engine contract). The engine wraps such a box and all its children in
  `save`, `opacity`, ..., `restore`, and multiplies any opacity set inside it (an image's, a nested box's) by
  the one it is in. Each part is faded on its own, not as one group: where parts of a faded box overlap (text on
  its own background) the lower one shows through a little more than in CSS. Transparency groups (form
  XObjects with tagged content inside) are left for later.
- **HTML:** `border-radius` and the four corner longhands, `opacity` (number or percentage). Different radii
  take the largest, elliptical corners are round, a percentage needs a known size (positioned boxes and
  images), and differing border sides keep square corners; each is reported. A table, list or rule with an
  opacity is wrapped in a stack that carries it.

## Consequences

- New corpus page `plans.html` and golden `html-plans`. Existing output is unchanged.
- `check:html-styles` compares opacity and the corner radii with Chromium.
- Fixed with it: `border` gave all four sides one shared edge, so a later side longhand changed every side.
