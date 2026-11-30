---
name: api-backend
description: Phase 3+ backend: Elysia API, auth, Drizzle schema, jobs, keys, entitlements, credits, audit, webhooks.
---

# API and backend (Phase 3+)

Source of truth: `docs/design/backend.md` (plus `data.md` for validation).

**Phase guard:** if the current phase in `CLAUDE.md` is earlier than Phase 3, stop and say so.

## Structure

- `apps/api/src/modules/<domain>/`: `index.ts` routes, `service.ts` logic, `model.ts` TypeBox schemas.
- `apps/api/src/plugins/`: auth guard, workspace context, rate limit, error handler, audit context.
- Only `apps/api` and `apps/worker` import `packages/db`.
- The generate endpoint calls the engine's `generatePdf` via the worker; the engine stays auth-free.

## Must-follow rules

- **Errors:** one shape, `{ error: { type, code, message, field?, errors?, requestId, docUrl? } }`,
  with types `authentication_error` 401, `permission_error` 403, `not_found` 404,
  `validation_error` 422, `payment_required` 402, `rate_limited` 429, `server_error` 500.
- **Every response** carries `X-Request-Id`; rate-limit headers on API-key routes.
- **Workspace isolation:** every query filters by `organization_id`; PostgreSQL row-level security
  backs it. Write a test that a key from workspace A can never read workspace B.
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

Integration tests call the Elysia app directly against real PostgreSQL and Redis via
Testcontainers. Cover: auth failures, isolation, billing exactly once, idempotent retries,
validation errors listing all problems, audit events written, webhook signatures.
