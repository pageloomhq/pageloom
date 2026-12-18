---
name: api-backend
description: Phase 3+ backend on temenos (Elysia): API, auth, Drizzle schema, jobs, keys, entitlements, credits, audit, webhooks.
---

# API and backend (Phase 3+)

Source of truth: `docs/design/backend.md` (plus `data.md` for validation) and adr/0133 (temenos).
`apps/api/AGENTS.md` and its `.agents/skills/temenos-*` are temenos's own rules for the app: follow them
too, and read `apps/api/node_modules/temenos/llms-full.txt` rather than guessing a temenos API.

**Phase guard:** if the current phase in `CLAUDE.md` is earlier than Phase 3, stop and say so.

## Structure

- temenos layout: `src/app.ts`, `src/config/env.ts`, `src/auth/` (Better Auth, roles in `access.ts`),
  `src/database/`, `src/common/guards/`, `src/modules/<name>/<name>.{schema,service,routes,test}.ts`.
  Make modules with `tmn gen module <name>`; run `tmn doctor` before calling work done.
- Tables live in `packages/db` (migrations: `bun run --cwd packages/db generate`, then `migrate`).
- Only `apps/api` and `apps/worker` import `packages/db`.
- Workspace = Better Auth organization. Roles owner, admin, editor, viewer (`src/auth/access.ts`).
  Creating workspaces, invitations and member roles are Better Auth's `/api/auth/organization/*` routes.
- The generate endpoint calls the engine's `generatePdf` via the worker; the engine stays auth-free.

## Must-follow rules

- **Errors:** temenos's shape `{ statusCode, error, message, code, requestId }` (adr/0133); throw
  temenos exceptions or module `errors({...})`, never build bodies. Validation lists every field (`fields`).
- **Every response** carries `X-Request-Id`; rate-limit headers on API-key routes.
- **Workspace isolation:** routes live under `/v1/workspaces/:workspaceId` (the tenant) with
  `guard: workspaceAccess(permission?)` (a temenos guard: 404 to non-members, before validation). Workspace-owned tables use
  `tenantId()` + `tenantPolicy()` + `.enableRLS()` and get `FORCE ROW LEVEL SECURITY` in a migration;
  query them inside `transaction()`. The app connects as `pageloom_app` (not the owner). The isolation
  test walks every workspace route without bodies (the guard answers first).
- api tests run the app on a real port with unique data (adr/0133); temenos 1.6 fixed rollback mode
  with the real login, but the tests were not moved to it.
- **Jobs and the worker:** production runs the api with `RUN_JOBS=false` and `bun run worker`
  (`src/worker.ts`). A new `job()`, `cron()` or listener a job's code needs must be `.use()`d in
  `src/worker.ts` too, or it never runs in production. Shared plugins are in `common/infra.ts`.
- **Billing (adr/0138):** `creditsService` in `modules/credits`. Direct generate: validate → layout →
  `hold` (402 when short; debit per Idempotency-Key) → stream → `record` usage, or `refund` when
  the PDF is not finished. Jobs: `require` one credit per record at queue time; `record(..., { debit:
  true })` in the transaction that marks the job succeeded. Rejected, invalid and failed requests are
  free; a source is never debited twice (unique `(kind, source)`). Plans: `can`/`limit` in
  `common/entitlements.ts`.
- **Money and credits** are integers. Ledger, usage and audit tables are insert-only.
- **API keys (adr/0141):** `@temenosjs/api-keys` beside Better Auth, lookup in `auth/api-keys.ts`.
  A key acts for its maker within its scopes: give every new workspace route a scope with
  `workspaceAccess(permission, { key: '<scope>' })` (no permission: `read` by default; a permission
  without `key` closes the route to keys). Generation paths call `pinned(body)` and `isTest()` from
  `common/api-key.ts`. Never log a key.
- **Audit (adr/0139):** every data-changing route calls `audit({ action, target, changes })`
  (`common/audit.ts`) inside its `transaction()`; use `diff()` for changed fields; never secrets or
  document data. Add each new mutating route to `AUDITED` in `modules/audit/audit.test.ts`.
  Better Auth workspace events are audited in `auth/workspace-hooks.ts`.
- **Webhooks (adr/0140):** call `emitWebhook(type, data)` inside the transaction of the change (ids
  and counts only, never document data); add the type to `EVENT_TYPES`. Deliveries go through
  `safeFetch` (`@pageloom/net`), signed `t=<unix>,v1=<hmac>`, retried per `WEBHOOK_RETRY_SECONDS`, then
  the endpoint pauses. Every outbound URL fetch uses `@pageloom/net`. temenos `Duration` numbers are
  seconds: write `'500ms'`.
- **Migrations:** drizzle-kit generated, committed, reviewed; expand then contract; never drop a
  column in the same release that stops using it.

## Testing

Integration tests run the app on a real port (`apps/api/test/helpers.ts`) against real PostgreSQL as
the app role; CI's `api` job sets that up. Locally: `docker compose -f docker/compose.yml up -d`, migrate,
then `bun test` in `apps/api` (tests skip with a warning when no database answers). Cover: auth failures, isolation, billing exactly once, idempotent retries,
validation errors listing all problems, audit events written, webhook signatures.
