# Engine inspection tools

Engine bugs are about layout, so the tools must show why the engine did what it did.

## Debug options (engine API)

```ts
generatePdf(template, data, resources, {
  debug: {
    stages?: ('resolved' | 'layout' | 'pagination' | 'displayList')[],   // return stage outputs
    paginationTrace?: boolean,
    textReport?: boolean,
    overlay?: boolean,            // draw box outlines and labels into the PDF (never in production output)
  }
})
```

Debug output is returned beside the PDF, never mixed into it (except `overlay`, used only locally and in the editor).

## Layout inspector (editor and local)

Overlay on the page: every box with its block ID, type, size, padding, margin and source (template block, HTML element). Click a box to see its computed style, data binding and resolved value. Toggle layers: boxes, baselines, page margins, header and footer areas.

## Pagination trace

One entry per break decision:

```json
{ "page": 2, "at": "b14/row 23", "reason": "table split: space left 18pt < row height 22pt",
  "rules": ["minRowsBottom=2 satisfied", "repeatHeaderRows=1 → header repeated on page 3"] }
```

Also records moved keep-together blocks, orphan and widow adjustments, anchors, and the second pass (page counts, references, last-page footer).

## Display list dump and diff

`--debug displayList` writes one JSON file per page (glyph runs with font and positions, paths, images, links, tags). `bun run engine:diff a.json b.json` lists differences, for comparing engine versions or template versions precisely.

## Text and font report

For each run: requested font, actual font per character range, fallbacks and why, shaping script and direction, line breaks chosen, auto-shrink results. Answers "why is this character a box" and "why did this line break here".

## Render report (stored per job)

Warnings with block IDs: ignored keep rules, scaled images, shrunk text, overflow, font substitutions, skipped HTML features, missing optional data. Visible to customers and in the admin panel.
