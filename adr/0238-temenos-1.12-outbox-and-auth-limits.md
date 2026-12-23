# 0238. temenos 1.12: job outbox and Better Auth limits from the framework

- Status: accepted
- Date: 2026-12-22
- Amended by: 0239 (the clean-up is temenos's; requests no longer wait for Redis)

## Context

On temenos 1.10 Pageloom carried two workarounds. Better Auth's rate limits read `X-Forwarded-For` as the
client typed it and counted per instance, so `auth/rate-limit.ts` replaced both. A job added after its
transaction was lost when Redis was down at that moment, until a sweep found it. temenos 1.12 (with
`@temenosjs/better-auth` 1.2) fixes the first, and makes `queue.add` part of `transaction()` when the app
has an outbox table.

## Decision

- **Outbox.** `outbox_events` (migration 0035) is given to `drizzle()` in the api and the worker. Render jobs,
  deliveries and webhook deliveries are added inside the transaction that writes their rows. The
  `webhooks.deliveries-queued` event, which only carried deliveries past the commit, is gone.
- **The sweeps stay** as the backstop for a queue that loses what it accepted (Redis emptied or restored).
- **No row-level security on the outbox**, the one table with a `tenant_id` without it: temenos's relay
  delivers every workspace's rows. Payloads hold ids and codes only, and no app code queries it.
- **Cleanup.** temenos never deletes delivered rows, so `outbox-cleanup` does, 7 days after delivery.
- **Sign-in limits.** `auth/rate-limit.ts` is gone; Better Auth uses temenos's `rateLimitStorage()` and client
  address. temenos also limits sign-in, sign-up, password and code requests itself, to 10 a minute per
  address (`AUTH_RATE_LIMIT_PER_MINUTE`) and 5 in 10 minutes per account.

## Consequences

- While Redis is down, a request that adds a job does not answer until Redis is back, because the BullMQ
  plugin waits for its connection. The job itself is safe: stored, and queued once Redis returns, even if the
  api restarts in between.
- People behind one shared address (an office) share the 10 a minute; raise the setting if that is too few.
- Self-hosted installs need migration 0035 before the new api starts, which `migrate` already ensures.
