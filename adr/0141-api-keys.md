# 0141. API keys

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.5 part B. `backend.md`: test keys free and watermarked, live keys billed; keys pinned to
an environment; renew with a grace period; revoke; never log a key. temenos 1.6 (`@temenosjs/api-keys`
1.1) runs keys beside Better Auth, takes several prefixes and carries a key's tenant, scopes and data
to the request.

## Decision

- **Keys.** `sk_live_…` and `sk_test_…`: the prefix and 32 random bytes (`generateApiKey`). Only the
  SHA-256 hash is stored, with the last 4 characters as a hint; the key is answered once, when it is
  made or renewed. Sent as `Authorization: Bearer` or `X-API-Key`.
- **Table `api_key`** (workspace-owned, forced row-level security) with name, prefix, hash (unique),
  scopes, environment, maker, expiry, revoked, replaced-by and last use. A key is found before its
  workspace is known: the lookup transaction sets `app.api_key_hash`, and a second policy,
  `api_key_lookup`, lets that transaction see the one row with that hash. Last use is written at most
  once a minute.
- **Who a key is.** A key acts for the owner or admin who made it: `workspaceAccess()` still checks
  that member's role, so a key stops working when they leave and never does more than they may. It
  also needs the route's scope: `read` (every member GET), `generate` (generate, validate, jobs),
  `templates` (create, drafts, publish, staging), `release` (production deploys and rollbacks),
  `webhooks`, `audit`. Routes without a scope (keys, settings, admin) are closed to keys. temenos
  refuses a key in another workspace (403 `TENANT_MISMATCH`). Two-factor applies to sign-in, not keys.
- **Managing keys.** `/v1/workspaces/:w/api-keys` for owners and admins, from a session only: make
  (default scopes `read`, `generate`), list, get, renew (a new key with the same settings; the old one
  keeps working for `graceHours`, default 24, at most 7 days), revoke (at once; the row stays). At most
  50 active keys. Live keys need the `liveKeys` entitlement (paid plans; 403 `PLAN_LIMIT`). Audited
  (`api_key.created`, `.renewed`, `.revoked`), and the same webhook events.
- **Test keys** are free: no credit hold or check; usage is recorded with `test: true` and 0 credits;
  jobs carry `test`. Every page gets "TEST" across the middle, turned and faint, in each section's
  overlay (`@pageloom/worker/test-mark`), so the engine draws it like any content.
- **Pinned keys.** A key with an environment generates only from it: the environment is filled in,
  and another environment or a version number is 403 `KEY_PINNED`.
- **Audit actor.** What a key does is recorded with `actorType: 'api_key'` and the key's id.

## Consequences

- A browser session is unchanged: live, billed, unpinned.
- Expiring-key reminders, per-key rate limits and usage per key are left for later.
