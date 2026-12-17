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
  `beforeHandle: workspaceAccess(permission?)` (404 to non-members). Workspace-owned tables use
  `tenantId()` + `tenantPolicy()` + `.enableRLS()` and get `FORCE ROW LEVEL SECURITY` in a migration;
  query them inside `transaction()`. The app connects as `pageloom_app` (not the owner). The isolation
  test walks every workspace route; add a sample body there for a new route that takes one.
- temenos sets the tenant only on the outermost `transaction()`, so `testApp(app, { database:
  'rollback' })` does not apply row-level security: api tests run the app on a real port instead.
- **Billing:** validate → check credits → queue → render → record one `usage_event` and one
  `credit_ledger` debit **in the same transaction**. Rejected, invalid and failed requests are free.
  `Idempotency-Key` replays return the original result without a second charge.
- **Money and credits** are integers. Ledger, usage and audit tables are insert-only.
- **API keys:** `sk_test_` (free, watermarked) and `sk_live_`; shown once, stored hashed; scopes,
  expiry, renew with grace period (`replaced_by`), revoke. Never log a key.
- **Audit:** every data-changing route calls `audit(tx, { action, target, changes })` in the same
  transaction; a test enumerates mutating routes and fails if one does not audit. Hash-chain per
  workspace (`prev_hash`, `hash`). Never log secrets or PDF data.
- **Webhooks:** HMAC-SHA256 signature over timestamp + body, unique event IDs, retries with backoff
  for 3 days, then pause the endpoint and email the owner.
- **Migrations:** drizzle-kit generated, committed, reviewed; expand then contract; never drop a
  column in the same release that stops using it.

## Testing

Integration tests run the app on a real port (`apps/api/test/helpers.ts`) against real PostgreSQL as
the app role; CI's `api` job sets that up. Locally: `docker compose -f docker/compose.yml up -d`, migrate,
then `bun test` in `apps/api` (tests skip with a warning when no database answers). Cover: auth failures, isolation, billing exactly once, idempotent retries,
validation errors listing all problems, audit events written, webhook signatures.
