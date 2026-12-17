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
- **Isolation.** Every workspace-owned table has `workspace_id` and a row-level security policy on
  `current_setting('app.workspace_id')`. A workspace request runs in `transaction()` that sets it with
  `set local`. The app connects as a role that does not own the tables and has no `BYPASSRLS`.
- **Jobs.** BullMQ through `@temenosjs/bullmq`; the worker renders with `@pageloom/engine` and
  `@pageloom/print`. Events that start jobs leave through the temenos outbox after commit.
- **Agent kit.** `tmn ai install` adds `AGENTS.md`, a one-line `CLAUDE.md` and the temenos skills inside
  each app folder; the root `CLAUDE.md` and our skills keep the monorepo rules. The `tmn mcp` server is
  added to `.mcp.json` for the apps.
- **Versions.** temenos and `@temenosjs/*` are pinned to exact versions. The 14-day age rule does not
  apply to the owner's own packages (owner's decision, 2026-12-17). Third-party packages they pull in
  still follow the rule unless the owner approves an exception for a named version. Approved
  2026-12-17: oxc-parser 0.162.0, croner 11.1.0 and bullmq 6.7.13 or later, pinned exactly.
- **Errors.** temenos's error shape `{ statusCode, error, message, code }` replaces the shape in
  `backend.md` unless 3.4 needs the full list of validation problems in one response, which then
  becomes an `errors` field on the same shape.

## Consequences

- Much less backend plumbing to write and test; guards default to "logged in", so a forgotten guard
  does not expose a route. `tmn routes` lists every route's access for the 3.14 review.
- We depend on a young framework (first release December 2026). It is the owner's, so fixes land
  upstream; a bug in temenos may block a Pageloom item until a release.
- Row-level security must work with temenos's per-request transaction scope; 3.1's isolation tests
  check this directly against PostgreSQL, not with fakes.
- The `docker/compose.yml` services stay (PostgreSQL 18.6, Redis 8.8.4); object storage is chosen at 3.3.

## Alternatives considered

- **Plain Elysia with our own wiring** (the previous design). Same libraries, but we would build and
  maintain the guards, error mapping, outbox, test helpers and job plumbing that temenos already has.
- **NestJS or another framework.** Not on Bun and Elysia, heavier, and would replace choices the design
  already made.
