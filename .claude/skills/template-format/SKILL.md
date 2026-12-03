---
name: template-format
description: Template model v2: sections, blocks, runs, styles, components, builder, editor commands, canonical JSON, linter, migrations, pdfme converter.
---

# Template model v2

Source of truth: `docs/design/model.md` (read only the part you need). Page setup and flow settings:
`docs/design/pagination.md`. Paragraph styles and marks: `docs/design/editor.md`.

## Shape (summary)

- `TemplateDocument`: formatVersion 2, sections, styles, components, fonts, computed, dataSchema, sampleData.
- `Section`: page setup, header/footer sets (default, first, even, last), underlay, overlay, body,
  when, forEach, numbering, orderBinding, fitToPages.
- `Block`: id plus one type: paragraph, heading, list, table, stack, row, grid, columns, canvas, image, formula,
  qr, barcode, shape, signature, formField, chart, keyValue, address, repeat, if, component, toc,
  horizontalRule, pageBreak, sectionBreak. Common: styleWhen, caption, bookmark, flow options.
- `Run`: text (marks), field (data chip), formula, pageNumber, pageCount, runningTitle, ref, now, image, break.

## Rules

- Lengths in points; colours hex sRGB; dates ISO 8601; enums, not free strings.
- Stable short IDs on every section and block; never use array positions as identity.
- Canonical form: fixed key order, defaults omitted, lengths rounded to 0.01 pt, adjacent identical runs merged.
- Strict schema: no unknown properties except the `x-` namespace and `meta`.
- Assets and fonts by ID, never inlined; sample data size-limited; limits: depth 64, 50,000 blocks.
- Styles by name, components by reference; plugins own block props; unknown namespaced blocks render a
  placeholder and a warning.
- Any shape change bumps `formatVersion` and adds a forward migration with a stored fixture of the old version.
  Exception until the first release: a new optional field keeps the version (adr/0032).
- Editor commands are pure `(doc, args) => newDoc` in `packages/core/src/commands`, shared by editors, undo and AI.
- `now` runs never read the clock; generation time is passed in.

## Builder

Stacks-and-rows TypeScript API in `packages/core/src/builder`; output must always pass schema and linter.

## Tests expected

Round trips (`load(save(t))` equals `t`, saving twice identical), migrations, linter rules, pdfme conversion.
