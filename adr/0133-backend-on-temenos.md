# 0133. Build the backend on temenos

- Status: proposed
- Date: 2026-12-17

## Context

Phase 3 builds `apps/api` and `apps/worker`. The stack in `docs/design/architecture.md` lists Elysia,
Better Auth, Drizzle, BullMQ and S3 as separate pieces that we would wire together ourselves: auth
guards, typed errors, validation, rate limits, request limits, transactions, an outbox for events,
jobs with retries, cron, test helpers and OpenAPI.

temenos (npm `temenos`, MIT, by the project owner) is an opinionated framework for Bun on Elysia that
already does that wiring, with one plugin per contract: `@temenosjs/drizzle` (data),
`@temenosjs/better-auth` and `@temenosjs/api-keys` (auth), `@temenosjs/bullmq` (queue),
`@temenosjs/redis` (cache, rate limits), `@temenosjs/s3` (storage), `@temenosjs/resend` (mail),
`@temenosjs/opentelemetry`, `@temenosjs/sentry`, `@temenosjs/stripe`. It uses the same libraries the
design already chose, so the change is how they are wired, not which ones run.

## Decision

`apps/api` and `apps/worker` are temenos apps. Nothing else uses temenos: `core`, `display-list`,
`pdf`, `engine`, `html`, `plugins`, `print` and its add-ons stay framework-free, and the package
boundaries in `contracts.md` do not change.

- **Layout.** Each app follows the temenos structure: `src/main.ts`, `src/app.ts`, `src/config/env.ts`,
  `src/auth/`, `src/database/`, `src/modules/<name>/` with the four files `schema`, `service`,
  `routes`, `test`. `tmn doctor` runs in CI for both apps.
- **Schema.** Drizzle tables stay in `packages/db` (shared by api and worker; only they import it).
  Each app's `src/database/` wraps the client with `database()` from `@temenosjs/drizzle` and
  re-exports the tables, so `db` and `transaction()` work as temenos documents.
- **Auth.** Better Auth through `@temenosjs/better-auth`, with its organization plugin (an
  organization is a workspace), two-factor plugin and admin plugin. API keys (3.5) through
  `@temenosjs/api-keys`, keys hashed and shown once as `backend.md` requires.
- **Isolation.** Workspace routes are `/v1/workspaces/:workspaceId/...`; that id is the temenos tenant
  (`createApp({ tenant })`) and `workspaceAccess()` answers 404 to anyone who is not a member. Every
  workspace-owned table has temenos's `tenant_id` column and policy (`tenantId()`, `tenantPolicy()`) on
  `app.tenant_id`, which `@temenosjs/drizzle` sets at the start of each workspace `transaction()`, with
  row-level security enabled and forced. The app connects as `pageloom_app`, which does not own the
  tables and has no `BYPASSRLS`; migrations run as the owner.
- **Workspaces and roles.** Roles are owner, admin, editor and viewer (Better Auth access control).
  Creating a workspace, invitations and member roles are Better Auth's `/api/auth/organization/*`
  routes; a workspace that requires two-factor authentication refuses those to members without it,
  as it does `/v1`. Every user gets a personal workspace at sign-up. Invitations need a verified email.
- **Jobs.** BullMQ through `@temenosjs/bullmq`; the worker renders with `@pageloom/engine` and
  `@pageloom/print`. Events that start jobs leave through the temenos outbox after commit.
- **Agent kit.** `tmn ai install` adds `AGENTS.md`, a one-line `CLAUDE.md` and the temenos skills inside
  each app folder; the root `CLAUDE.md` and our skills keep the monorepo rules. The `tmn mcp` server is
  added to `.mcp.json` for the apps.
- **Versions.** temenos and `@temenosjs/*` are pinned to exact versions. The 14-day age rule does not
  apply to the owner's own packages (owner's decision, 2026-12-17). Third-party packages they pull in
  still follow the rule unless the owner approves an exception for a named version. Approved
  2026-12-17: oxc-parser 0.162.0, croner 11.1.0 and bullmq 6.7.13 or later, pinned exactly.
- **Errors.** temenos's error shape `{ statusCode, error, message, code, requestId }` replaces the
  shape in `backend.md`; validation errors list every field in `fields`.

## Consequences

- Much less backend plumbing to write and test; guards default to "logged in", so a forgotten guard
  does not expose a route. `tmn routes` lists every route's access for the 3.14 review.
- We depend on a young framework (first release December 2026). It is the owner's, so fixes land
  upstream; a bug in temenos may block a Pageloom item until a release.
- Row-level security must work with temenos's per-request transaction scope; 3.1's isolation tests
  check this directly against PostgreSQL, not with fakes. temenos 1.4 sets the tenant only on the
  outermost `transaction()`, so its `database: 'rollback'` test mode cannot test row-level security:
  the api tests run the app on a real port and use unique data instead of rolling back.
  Update (temenos 1.5): the tenant now reaches nested transactions and rollback tests, but with the
  real Better Auth login (`auth: 'real'`) a rollback test's session is not seen by the app's own
  routes, so the api tests stay on a real port with unique data until that is fixed upstream.
  Workspace access is a temenos `guard`, which runs before validation, and the tenant comes from
  `tenantFromPath('/v1/workspaces')`.
- The `docker/compose.yml` services stay (PostgreSQL 18.6, Redis 8.8.4); object storage is chosen at 3.3.

## Alternatives considered

- **Plain Elysia with our own wiring** (the previous design). Same libraries, but we would build and
  maintain the guards, error mapping, outbox, test helpers and job plumbing that temenos already has.
- **NestJS or another framework.** Not on Bun and Elysia, heavier, and would replace choices the design
  already made.
