# 0165. Templates as code

- Status: accepted
- Date: 2026-12-20

## Context

Build item 4.16 asks for "Templates as code: styles × layouts, build script, golden previews", checked by
"Build validates and previews every template" (`docs/specs/templates-as-code.md`). The starters from 4.12a
(adr/0163) were six TypeScript files in `apps/api/src/common/starters`, each with its own colours and type
sizes, so a new look meant copying every layout.

## Decision

- A new private package `@pageloom/templates` in `packages/templates` (the spec's root `templates/` folder,
  moved into the workspace so the api and tests import it like any package). It depends on `@pageloom/core`
  only and is portable (no `node:*`, `bun:*`, React).
- `src/styles/*.ts`: one `TemplateStyle` per style (classic, swiss, quiet-luxury): font family, palette
  (ink, muted, accent, line, shade, danger), type scale, spacing, rule width and panel look.
- `src/layouts/*.ts`: one `Layout` per document kind (invoice, quote, receipt, letter, certificate, packing
  slip). A layout gets a kit built from a style and uses only its tokens and helpers, never raw colours or
  sizes, so every layout works with every style.
- `src/data/*.ts`: extra sample sets per layout (long, right to left), stored as `sampleSets` (adr/0157).
- `starters()` builds every layout × style as canonical template JSON. The default style keeps the layout's
  id (`invoice`), others add the style (`invoice-swiss`), so templates made from 4.12a starters keep working.
  The starters API lists each starter's `layout` and `style`; the studio gallery filters by style.
- `apps/api/scripts/build-templates.ts` (`bun run build:templates`) runs the schema, canonical check, linter,
  data schema and design check on every starter × sample set (the short set must be clean and fit one
  page), prints each to `dist/templates/previews/*.pdf`, writes `dist/templates/<id>.json` and `index.json`,
  and compares PDF SHA-256s with `packages/templates/goldens.json`. It lives in apps/api because printing
  needs the worker's render wiring, which a portable package can't import. CI runs it in the api job; a
  changed golden fails until it is reviewed and rewritten with `--update`.

## Consequences

- Adding a style gives every layout a new look; adding a layout gives it every style.
- PDF hashes as goldens catch any output change, but a reviewer looks at the PDFs in `dist/templates/
  previews`; engine changes that move pixels need the goldens rewritten in the same PR.
- Tables still use the engine's default table look; table tokens can join the style later.
- Thumbnails are drawn by the studio's engine worker, not stored in the index.
