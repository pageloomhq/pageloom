# Form field and signature field

Fillable PDF fields (adr/0176). `formField` makes a field the reader of the PDF types into, ticks or
picks from; `signature` makes an empty signature field to sign later.

## Props

| Prop | Meaning |
|---|---|
| `field` | Data path the field starts from; also its name in the PDF form (dots become `_`). |
| `kind` | `text` (default), `multiline`, `checkbox` or `choice` (`formField` only). |
| `label` | What screen readers and tooltips say; else the data path. |
| `options` | The choices of a `choice` field (required there, refused elsewhere). |
| `width`, `height` | Points; else the width it is given and a height for its kind. |
| `required`, `readOnly`, `maxLength`, `fontSize` | Field rules and text size. |

## Behaviour

- The starting value is read from the data; nothing there leaves the field empty. Check boxes are
  ticked when the value holds (`true`, a non-empty text). Signature fields start empty.
- The engine lays out the value in the template's fonts; the PDF writer shows it as the field's
  appearance, so it prints and passes PDF/A and PDF/UA. What the reader types is drawn by the reader.
- The box never splits; it moves to the next page whole.
- Tagged as a `Div` whose box is decoration, holding a `Form` element for the widget.
- Repeated names (a field in a repeat) get `_2`, `_3`, ... in the order shown.

## Example

```json
{ "id": "agree", "t": "formField", "kind": "checkbox", "field": "consent", "label": "I agree" }
```
