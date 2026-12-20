# Building starter templates

Layouts (`src/layouts`) are written once against a kit made from a style (`src/styles`); use only the kit's
tokens and helpers, never raw colours or sizes. Sample sets beyond the short one live in `src/data`.

```bash
bun run build:templates            # validate every layout × style × sample set, print previews, check goldens
bun run build:templates --update   # rewrite packages/templates/goldens.json after reviewing the PDFs
```

Output: `dist/templates/<id>.json`, `dist/templates/index.json`, `dist/templates/previews/*.pdf`. See adr/0165.
