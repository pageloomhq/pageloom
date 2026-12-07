# Templates as code (spec)

Starter templates are source files, not hand-edited JSON, adopted from OpenTempl's template kit. They are
reviewable in pull requests, validated in CI, and built into the template JSON the studio loads.

## Layout

```
templates/
├── kit/               helpers: page(), section(), heading(), table(), field(), row(), stack(), image(), qr()…
├── styles/            one file per style: fonts, palette, type scale, spacing, table and header looks
│   ├── swiss.mjs
│   └── quiet-luxury.mjs
├── layouts/           one file per document kind, written once and styled by any style
│   ├── invoice.mjs
│   ├── certificate.mjs
│   └── report.mjs
├── data/              sample data per layout (several sets: short, long, right-to-left)
└── BUILDING.md
scripts/build-templates.ts   validates and writes dist/templates/*.json and an index
```

## Rules

- A layout uses only style tokens (`style.color.accent`, `style.type.h1`), never raw values, so every layout
  works with every style; page size adapts through the template builder.
- The build runs the schema, the linter and the design check on every layout × style × sample-data
  combination; any error fails CI.
- Golden previews are rendered for each combination and reviewed in pull requests.
- Output is canonical template JSON (formatVersion 2) plus an index with names, tags, sizes and thumbnails.
- The AI assistant and MCP `search_starters` read the same index.

## Tests

Build succeeds for all combinations; canonical output is stable (re-running changes nothing); thumbnails
regenerate only when inputs change.
