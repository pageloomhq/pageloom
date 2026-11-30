# 0006. Model v2 stored shape

- Status: accepted
- Date: 2026-11-30

## Context

Turning `docs/design/model.md` into types showed that the table shape differed between `model.md`,
`pagination.md` and `tables-lists.md`, that two properties were both called `name`, and that "defaults
omitted" clashed with required table settings. Stored templates fix these choices for good.

## Decision

The TypeScript types in `packages/core/src/model/types` describe the **stored JSON**.

- A table column holds `width`, `min`, `header`, `path`, `cell`, `footer`, `format` and `align`.
- A static table cell is `{ blocks, colspan?, rowspan?, … }`, or `null` when covered by a merge.
- `headerRows` is a number (default 1) and `repeatHeaderRows` a boolean (default true).
- Column headers are `Run[]`, never a plain string.
- `signature` and `formField` use `field` for their data name; `name` is only a block's label.
- Properties with a default are optional.
- Paragraphs and headings take direct formatting in `paragraph` (alignment, spacing, indents, tab stops,
  direction, list). Flow options stay on the block.
- The canonical form follows the schema: `default` marks what is omitted and `x-unit: pt` what is rounded.
  Only defaults that no named style can override are omitted, so flow options, marks and paragraph settings
  are always kept. Besides the documented table and page defaults: `gap` 0, canvas `rotation` 0 and
  `pushDown` false, cell spans 1, `headerColumn` false, image `fit` contain, `align` centre, `opacity` 1
  and `cornerRadius` 0. Maps, lists and objects that mean nothing when empty, such as `styles`, `meta`,
  `indent` or `border`, are omitted. Empty values that can override or hide something, such as `tabStops`,
  `fallback`, `rows` or a header set, are kept.
- The content hash is SHA-256 of the compact canonical JSON.
- Property names are limited to 200 characters. `x-` data is free JSON, like `meta`.
- The linter allows links to `#blockId`, `https:`, `http:`, `mailto:` and `tel:` only.
- Validation checks the published JSON Schema itself with our own checker. Each schema pattern has a
  hand-written checker, so no regular expression runs on user input and no code is generated at runtime.
- Schema ID: `urn:pageloom:schema:template:2`.

## Consequences

- One schema is both published and enforced; a new keyword or pattern needs support in the checker.
- Schemas are typed as `TUnsafe<T>`: TypeScript cannot expand TypeBox's static types through recursive
  blocks. Our helpers check each object schema against its type instead. TypeBox's `Value` functions are
  not used.
- `dataSchema` and chart `props` are free JSON for now. Tightening them later needs care, and a format
  version bump once templates are published.

## Alternatives considered

- **`runs` as cell content:** cells could not hold images, formulas or nested tables.
- **String column headers:** two forms of the same thing, and no rich text.
- **`Value.Check` or `TypeCompiler`:** both run patterns through `RegExp`, the compiler generates code, and
  union errors do not say where the problem is.
