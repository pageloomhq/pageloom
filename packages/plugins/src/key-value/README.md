# Key-value list

Labels with their values. Either `items`, each with `label` and `value` runs, or a `binding` to a list of
`{ "label": …, "value": … }` objects.

- `columns`: labels in one column and values beside them, 8 pt apart, tops aligned. The label column is
  `labelWidth`, or as wide as the longest label up to half the width. With `direction: rtl` the labels are on
  the right.
- `inline`: one line for each item: the label, a space, the value. Write any colon in the label.
- An item with an empty value still shows its label.
- Divides between items, never inside one; an item taller than a page is an error.

```json
{ "id": "meta", "t": "keyValue", "layout": "columns",
  "items": [{ "label": [{ "r": "text", "text": "Invoice no." }], "value": [{ "r": "field", "path": "number" }] }] }
```
