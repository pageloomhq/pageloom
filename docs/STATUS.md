# Status

Updated by `/handoff` at the end of every session; loaded automatically at the start of the next one.
Keep it under 40 lines.

- **Last item worked on:** 0.3 Model v2 types
- **State:** code complete and committed on `feat/0.3-model-v2`: types, schema and validation (`1153b19`),
  serializer and hash (`31ec17a`), linter (`3fb0ee5`); reviewed and the nine findings fixed; all checks
  passed. Remaining: push, pull request, merge
- **Next item:** 0.4 Template builder and pure editor commands (after 0.3 is committed and merged)
- **Open problems:**
  - Linter misses a component cycle through a pattern fill in a named style
    (`packages/core/src/lint/index-template.ts:63`)
  - Table presets (plain, grid, zebra) are not built-in styles, so using one is reported unless the template
    defines it (`packages/core/src/lint/rules/references.ts:5`)
  - The engine must not expand components of a template with `lint.component_cycle` or `lint.expanded_*`
  - The link allow list is only linted; the PDF writer and HTML output must enforce it too
    (`packages/core/src/lint/rules/links.ts:4`)
  - `dataSchema` and chart `props` are free JSON until 2.9 (`packages/core/src/model/types/document.ts:81`)
  - Live design doc needs the model v2 changes (ADR 0006) and the object storage note
  - Preview equals PDF only if browser and server get the same prepared images
    (`adr/0005-deterministic-output.md:19`); no requirement for that yet
  - Compose file never run (Compose plugin missing, no Docker daemon access)
- **Decisions made this session:** ADR 0006 model v2 stored shape (table shape, `field` on signature and
  form field, `paragraph` direct formatting, canonical defaults, content hash, own schema checker, no
  `RegExp` on input, 200-character property names, link allow list). Dependencies approved: `@sinclair/typebox` 0.34.52 (the line Elysia needs),
  `fast-check` 4.10.2. TypeBox `Value` functions do not work on these schemas: use `validateTemplate`
- **Notes for next session:** the 0.4 prompt is in `docs/steps.md`; after changing the schema run
  `bun run scripts/generate-schema.ts`; every new schema pattern needs a checker in `patterns.ts`; permission
  rules block listing `node_modules`; local Bun is 1.4.5, repo pins 1.4.4; the root `generate` script is added
  when `scripts/generate.ts` exists
