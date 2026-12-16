# Formula

A formula on its own line, in LaTeX (`mode: "math"`) or as mhchem chemistry (`mode: "chem"`, the inside of
`\ce{…}`), set in display style with the math font: the first font that the resources list for the script
`Zmth` and that has an OpenType MATH table (adr/0117).

- Centred. `spaceBefore` and `spaceAfter` of the style add room (6 pt each by default); `size` and `color` apply.
- Never divided between pages. A formula wider than its column is set smaller, down to half its size; past
  that the render fails with `render.text`.
- A formula that cannot be read fails with `math.parse_error` and the position in its text.
- Read to screen readers as a `Formula`, with spoken text such as "the fraction 1 over n squared, end
  fraction" (adr/0120).
- `numbered` is refused for now (`render.unsupported`).

Formulas in a sentence are `formula` runs in a paragraph, heading or cell. They sit on the text baseline, at
the text's size, and are never broken inside.

```json
{ "id": "roots", "t": "formula", "mode": "math", "latex": "x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}", "display": "block" }
```
