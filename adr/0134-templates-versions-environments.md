# 0134. Templates, versions, environments and rollback

- Status: accepted
- Date: 2026-12-17

## Context

Build item 3.2: templates with immutable published versions that record the engine they were published
with, draft, staging and production environments, pinning and rollback. Check: old versions identical
after an upgrade. Built on temenos (adr/0133); every table is workspace-owned with row-level security.

## Decision

- **Tables** (`packages/db/src/templates.ts`): `template` (name and draft, with a revision counter),
  `template_version` (numbered per template) and `template_deployment` (insert-only history of what each
  environment serves).
- **Stored bytes.** Drafts and versions are stored as compact canonical JSON in `text`, not `jsonb`:
  jsonb reorders keys, and a later `canonicalTemplate` could differ, so only text keeps a version's bytes
  exactly as published. `hash` is `hashTemplate` of it.
- **Immutable history.** A trigger refuses every `UPDATE` of `template_version` and
  `template_deployment`; rows go only with their template or workspace.
- **Publish** validates the draft, refuses linter errors and blocks without a plugin
  (`TEMPLATE_NOT_PUBLISHABLE`, 422, every problem in `details.errors`), and records `engineVersion`,
  the latest profile and `computeRequires` (adr/0055, adr/0056).
- **Environments.** The draft is the draft environment; `staging` and `production` each serve a
  version. A deployment pushes a version; a rollback row (`rollback_of`) pops the top, so repeated
  rollbacks walk back through earlier deployments and never forward.
- **Pinning.** `GET .../resolve?environment=` or `?version=` (exactly one) returns the version a render
  uses, after `checkRequires` against this engine and its plugins: a version this engine cannot render is
  `TEMPLATE_CANNOT_RENDER` (409), never rendered differently. Generation (3.3) starts there; API keys
  pinned to an environment or version come with 3.5.
- **Roles.** Viewers read; editors (`content: write`) create, save, publish and deploy to staging;
  owners and admins (`content: release`) also deploy to production and roll it back.
- **Draft saves** send the whole template with the revision they started from; another save in between
  is `DRAFT_CHANGED` (409, with the current revision). Saving editor commands, as `backend.md` lists,
  comes with the studio editor (Phase 4), which owns the command log.

## Consequences

- A published version is safe from engine upgrades and from code that might rewrite it.
- `template` can still be renamed or deleted; deleting one deletes its versions (not built yet).
- Listing computes each template's environments from its history: fine for hundreds of templates;
  a current-deployment view can come later if lists grow.

## Alternatives considered

- **jsonb columns.** Smaller and queryable, but they do not keep bytes, which the check needs.
- **One mutable row per environment.** Simpler, but loses the history a rollback and the audit (3.6) need.
