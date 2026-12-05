# Key-value list

Labels with their values. Either `items`, each with `label` and `value` runs, or a `binding` to a list of
`{ "label": …, "value": … }` objects.

- `columns`: labels in one column and values beside them, 8 pt apart, tops aligned. The label column is
  `labelWidth`; without it, as wide as the longest label if everything then fits unwrapped, otherwise up to half
  the width, and less if the values' longest word needs it. With `direction: rtl` the labels are on the right;
  with `auto`, by the first letter of the labels.
- `inline`: one line for each item: the label, a space, the value. Write any colon in the label.
- An item with an empty value still shows its label.
- Divides between items, never inside one; an item taller than a page is an error. Inside a stack or other
  container it does not divide (item 2.2). Dividing a very long list takes time with the square of its items.
- `spaceBefore`, `spaceAfter` and `indent` of its style stand around the whole list. A first line or hanging
  indent is refused.
- A bound list counts against the 100,000 items a document may have, as every list a block reads does.

```json
{ "id": "meta", "t": "keyValue", "layout": "columns",
  "items": [{ "label": [{ "r": "text", "text": "Invoice no." }], "value": [{ "r": "field", "path": "number" }] }] }
```
