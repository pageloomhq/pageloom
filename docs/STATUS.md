# Status

Updated by `/handoff` at the end of every session; loaded automatically at the start of the next one.
Keep it under 40 lines.

- **Last item worked on:** 0.4 Template builder and pure editor commands
- **State:** code complete, committed on `feat/0.4-builder-commands`: commands and ADR 0007 (`e582475`),
  builder (`dcdd614`); lint, typecheck, tests, dependency and size checks passed. Not reviewed (reviewer
  subagent not run). Remaining: review, push, pull request, merge
- **Next item:** 0.5 pdfme to v2 converter (after 0.4 is merged)
- **Open problems:**
  - Commands expect a valid template and check only the values they add; a future API must check argument
    shapes before running them (`adr/0007-editor-command-semantics.md`)
  - Every command walks the whole template, not benchmarked (`packages/core/src/commands/locate.ts:21`)
  - No text target for key-value or continuation-row text (`packages/core/src/commands/inline.ts:13`);
    there is no delete command yet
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
  - `pageloom-dev` MCP server did not start: `bun` (in `~/.bun/bin`) is not on its `PATH`
- **Decisions made this session:** ADR 0007 editor command semantics (caller-supplied IDs, `before`/`after`
  or parent and index positions, UTF-16 text offsets with other runs counting as one, `command.*` errors
  under the `template` stage). Builder is exported as the `build` namespace. No new dependencies
- **Notes for next session:** the 0.5 prompt is in `docs/steps.md`; the converter can use `build` from
  `@pageloom/core`; prefix shell commands with `PATH="$HOME/.bun/bin:$PATH"` until `PATH` is fixed; after
  changing the schema run `bun run scripts/generate-schema.ts`; every new schema pattern needs a checker in
  `patterns.ts`; permission rules block listing `node_modules`; local Bun is 1.4.5, repo pins 1.4.4; the
  root `generate` script is added when `scripts/generate.ts` exists
