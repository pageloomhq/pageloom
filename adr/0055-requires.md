# 0055. What a published version requires

- Status: accepted
- Date: 2026-12-06

## Context

`docs/design/model.md` says every published version records `requires` (the plugin versions it uses and an
engine version), and that an older engine "refuses clearly". Publishing is Phase 3 (3.2) and engine versions and
profiles are 1.11, but the shape and the check are engine logic that must be settled before plugins multiply.

## Decision

- **Shape:** `requires = { engine: string, plugins: Record<string, number> }`. `engine` is `major.minor.patch`.
  `plugins` has one entry for every block type the template uses, built-in or not, with that plugin's `version`.
- **Computed, never written by hand:** `computeRequires(template, registry, engine)` walks the template,
  including component definitions, and records `registry.get(type).version` for each type used. The caller passes
  the engine version; the engine does not own a version number until 1.11 defines one. Until then the minimum
  engine is the one doing the publishing.
- **Checked first:** `computeRequires` validates the template and returns its errors if it is invalid, because the walk
  reaches blocks only where the schema allows them. `checkRequires` validates the shape of a stored record (a
  version string, whole plugin versions from 1) and returns one `template.schema` error for a damaged one.
- **Unused components:** a component definition nobody uses still counts, so the record may ask for more than a render
  needs, never less.
- **Unknown type:** a block whose type has no plugin is `template.block_type` at its path; nothing is recorded
  for it. A type is never skipped silently.
- **Checking:** `checkRequires(requires, registry, engine)` returns every problem, not the first:
  `engine.too_old` (the running engine is older than `requires.engine`), `plugin.missing` (no plugin of that
  type), `plugin.too_old` (the plugin's version is lower than required). A plugin newer than required is fine:
  plugins migrate old blocks (`migrate`), and the golden suite proves that renders are unchanged.
- **Where:** pure functions in `@pageloom/engine`. The record itself is stored with a published version by the
  backend (3.2); the template stays free of it, so editing never changes it.
- **Catalog:** `engine.too_old`, `plugin.missing`, `plugin.too_old`, stage `template`.
- **Versions** compare as three whole numbers; pre-release tags and ranges are not supported.

## Consequences

- An older engine refuses a template that needs a newer plugin with a message naming it, instead of failing in
  layout. The editor can show the same error as a placeholder (Phase 4).
- 1.11 may replace "the publishing engine" with a real minimum when compatibility profiles exist, without changing
  the shape.
- `walkTemplate` is exported from `@pageloom/core` so the engine does not copy the schema walk.
