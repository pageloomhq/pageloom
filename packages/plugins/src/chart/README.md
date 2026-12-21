# chart

Bar, line and pie charts of a list in the data (adr/0178), drawn as vectors with their labels set in
the template's fonts.

```json
{ "id": "sales", "t": "chart", "kind": "bar", "binding": "sales",
  "props": { "label": "month", "values": ["north", "south"], "names": ["North", "South"],
             "title": "Sales by region", "alt": "Sales by month and region", "height": 200 } }
```

| Prop | Default | Meaning |
| --- | --- | --- |
| `label` | `label` | Field of each item that names it (the category) |
| `values` | `["value"]` | Fields with the numbers, 1 to 8 series; a pie uses the first |
| `names` | the field names | Series names in the legend |
| `height` | 200 | In points (40 to 2,000), title and legend included |
| `colors` | built-in set | `#rrggbb`, one per series (a pie: per slice) |
| `title` | none | Centred above the chart |
| `alt` | kind and title | What a screen reader says (the chart is a `Figure`) |
| `legend` | pie, or 2+ series | Swatches and names under the chart |
| `min`, `max` | from the data and 0 | Ends of the value axis |
| `stacked` | false | Bar charts: each item's bars on top of each other, negatives below zero (adr/0232) |
| `axisFormat` | plain | Value axis numbers: `number`, `integer`, `percent` (0.25 is 25%) or `{ "type": "currency", "currency": "EUR" }` |
| `labelFormat` | none | Each item's label through a format, such as `{ "type": "date", "dateStyle": "medium" }` |

- At most 1,000 items. A missing value leaves a gap; a pie refuses negative values.
- A missing list draws an empty chart, so a chart just added in the studio shows.
- Never splits across pages: it is one atomic box as tall as `height`.
- Values are read exactly (`ValueReader.number`) and shown with at most two decimals on the axis.

## Data graphics (adr/0179)

| Kind | `binding` | Props |
| --- | --- | --- |
| `progress` | a number | `min` (0), `max` (100), `showValue`, `colors` |
| `sparkline` | a list of numbers, or items with `values[0]` | `min`, `max`, `colors` |
| `rating` | a number of stars, rounded to halves | `max` (5 stars, at most 10), `colors` |
| `kpi` | a number or text, shown as the data's text | `title`, `compare` (data path) |

Default heights: 12, 24, 14 and 56 points. A missing number draws an empty graphic.
