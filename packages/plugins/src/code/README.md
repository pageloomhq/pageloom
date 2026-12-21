# code

Code from the template or the data, highlighted, on a shaded box (adr/0182).

```json
{ "id": "example", "t": "code", "language": "ts", "lineNumbers": true, "font": "mono",
  "code": "const total = items.reduce((sum, i) => sum + i.price, 0);" }
```

| Prop | Meaning |
| --- | --- |
| `code` | The code; or `binding`, the data path of it (not both) |
| `language` | js, ts, json, python, sql, shell, html, xml, css; else plain |
| `lineNumbers` | Grey numbers before each line |
| `font` | A template font ID; a monospaced one keeps columns. The studio sets new blocks in the bundled JetBrains Mono (adr/0230) |

- Tabs are four spaces; indents are kept. At most 200,000 characters.
- Divides between lines across pages; each part keeps its shading and padding (6 pt).
- Tagged as a paragraph; the shading is an artifact.
