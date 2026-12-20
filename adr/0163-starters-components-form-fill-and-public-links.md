# 0163. Starters, components, form fill and public links

- Status: accepted
- Date: 2026-12-20

## Context

Build item 4.12 asks for "Starters, components editor, form-fill, public links", checked by "Invoice in
< 5 minutes". `overview.md` says "Never a blank page: starters, AI, imports"; `backend.md` lists "from starter"
for template creation; `model.md` has `components: Record<string, Block[]>` with `{ t: 'component', ref }`
blocks; `data.md` describes form-fill pages generated from the data schema that submit to the normal generate
flow. Templates as code (4.16, `docs/specs/templates-as-code.md`) will later build starters from layouts and
styles; until then the starters need a home that 4.16 can replace without changing the API.

The item is built in four pull requests: 4.12a starters, 4.12b components editor, 4.12c form fill in the
studio, 4.12d public links.

## Decision

### Starters (4.12a)

- Six starters (invoice, quote, till receipt, business letter, certificate, packing slip) are written with the
  core template builder in `apps/api/src/common/starters/`, one shared look (`kit.ts`). Each has a data
  schema and sample data. Tests check each is canonical, lint-clean, its sample data passes its own schema,
  and it lays out on one page with no design-check errors or warnings.
- `GET /v1/starters` (summaries with the first page's size) and `GET /v1/starters/:id` (with the template)
  are public and cacheable: they hold nothing of anyone's, and assistants (MCP `search_starters`) read them too.
- `POST /v1/workspaces/:w/templates` takes `starter` in place of `template` (both: 400 `ONE_SOURCE`; unknown:
  404 `STARTER_NOT_FOUND`); the draft is a copy, and the audit event records the starter.
- The studio's New template dialog shows Blank and the starters as a radio group, each starter's first page
  drawn by the engine worker (`thumbnail` request) from its sample data; a starter opens in the designer.
- 4.16 replaces the builder files with templates as code; the routes and IDs stay.

### Components (4.12b)

- Components stay per template (`template.components`), as the model says. The studio gets a Components
  section in the left panel: make a component from the selected blocks (the blocks move into the component
  and an instance takes their place), insert an instance, rename, detach an instance (a copy of the blocks with
  new IDs takes its place), delete a component that nothing uses, and edit one.
- Editing a component shows its blocks alone on a page of the template's first section, with the same editor
  (typing, formatting, tables); leaving writes them back as one undo step, and every instance follows.
- The pure functions behind these live in `@pageloom/core` (`createComponent`, `renameComponent`,
  `detachComponent`, `deleteComponent`, `componentUses`; an instance is added with `insertBlock`), so undo
  and AI share them. On the page an instance is picked as one block (the bounds of the engine's copies,
  whose IDs end `@<instance>`), and a double click on it edits the component.

### Form fill (4.12c)

- `@pageloom/core` gains `formFromSchema(schema, data?)`: the fields of a data schema as a form tree (text,
  number, date, yes/no, choice, list of rows, group), with labels from the field names and the schema's
  `description`, and empty values for a new record. The studio renders it at
  `/w/:w/templates/:t/fill`: inputs, editable tables for lists with add and remove, groups for objects,
  checked live with `validateData` (the same check as the API), a preview drawn by the engine worker, and
  Create PDF through the normal generate route (a signed-in member, live and charged like any generation).

### Public links (4.12d)

- A `public_link` row per link (workspace row-level security, as every workspace table): template, the
  environment it serves (production or staging; a deploy changes what the link serves), test or live, optional
  expiry and most uses, the SHA-256 of a random 32-byte token (shown once, like an API key's secret), its first
  characters for display, who made it, uses, revoked time. Owners and admins make and revoke live links;
  editors may make test links (free and watermarked, as test keys).
- `GET /v1/public/forms/:token` answers the template's name and data schema only (never the template, its
  sample data or the workspace); `POST /v1/public/forms/:token/pdf` checks the data with the version's schema
  (refused data is never rendered or billed), then streams the PDF through the generate path, charged to the
  workspace for a live link. Both are public, rate limited per address, and answer 404 for unknown, expired,
  used-up or revoked links alike. Each PDF made through a link counts a use; the audit log records making and
  revoking links (generation is covered by usage and the ledger, as in adr/0139).
- The studio serves the form at `/f/:token` without signing in, from the same form component.

## Consequences

- The starters are code in the api until 4.16; changing one is a pull request with its tests.
- A public link spends the workspace's credits without a key: expiry, most uses, revoke and the rate limit
  are the controls, and the form never shows the template's sample data.
- There is no live preview on the public form page: the studio's preview needs the workspace's fonts and
  pictures, which are not public. The person filling it gets the PDF itself.
