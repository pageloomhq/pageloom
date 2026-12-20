# Design check (spec)

Rules that catch unreadable or low-quality output before a template is published, adopted from OpenTempl's
design check and extended. They run in the template linter (studio, publish, API, CI, MCP `check`) and their
results appear in the render report.

| Rule | Default | Severity |
|---|---|---|
| Text contrast against its background (solid, gradient sampled, or image region sampled) | WCAG AA: 4.5:1 for body text, 3:1 for text 18 pt+ or 14 pt+ bold | Warning (error if below 2:1) |
| Minimum text size | 6 pt body text in print; 9 pt in screen-only documents | Warning |
| Image effective resolution at placed size | Under 150 DPI warning, under 96 DPI strong warning (print profile: 300/200) | Warning |
| Text outside the page or into the bleed | Any glyph outside the trim box | Error |
| Text too close to the page edge | Inside 3 mm of the trim edge | Warning |
| Overlapping text boxes in design mode | Any overlap of two text items | Warning |
| Too many fonts | More than 3 families, or more than 6 styles | Warning |
| Missing alt text | Images without alt text that are not marked decorative (`alt: ""`, adr/0161) | Warning |
| Empty placeholders | Fields with no sample data, empty text boxes | Warning |
| Text shrunk heavily by fit-to-box | Below 70% of its set size | Warning |
| Colours outside print gamut (later, with CMYK) | — | Info |

- Each result names the block, the rule, the measured value and a fix ("Darken the text to #4A4A4A or larger
  than 18 pt").
- Rules are pure functions over the laid-out document (layout tree and display list), so they are identical in
  the studio, API and MCP.
- Workspaces can tune thresholds or disable rules; errors block publishing, warnings do not.
- The studio shows warnings in a Check panel and as subtle markers on the page.

## Tests

One golden case per rule just above and just below its threshold; gradient and image backgrounds; right-to-left
and CJK text.
