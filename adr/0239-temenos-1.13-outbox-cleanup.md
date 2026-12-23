# 0239. temenos 1.13: outbox clean-up from the framework, requests that no longer wait for Redis

- Status: accepted
- Date: 2026-12-22

## Context

ADR 0238 left two things to work around on temenos 1.12: nothing deleted delivered outbox rows, so Pageloom
had an `outbox-cleanup` cron, and a request that added a job did not answer while Redis was down. temenos
1.13 (with `@temenosjs/drizzle` 1.4 and `@temenosjs/bullmq` 1.4) fixes both.

## Decision

- **Clean-up.** `common/outbox.ts` and its cron are gone. temenos deletes rows 7 days after delivery, its
  default and what the cron did. It starts a minute or two after the api or worker does, then runs about
  hourly. Rows still waiting and dead letters stay.
- **Redis down.** The plugin's default timeout (2 seconds) stays. A job added inside `transaction()` is
  stored with the data, so the request answers and the job is queued once Redis is back.
- **The sweeps stay**, for the reason in ADR 0238.
- The other features of 1.13 (subscriptions, outgoing webhooks, audit log, notifications, dashboards) are
  not turned on: Pageloom has its own, or needs a decision first.

## Consequences

- With Redis stopped, adding a job answers `201` in about 1 second; with Redis hanging, in 2 to 3 seconds.
- `refundSoon` adds its job outside a transaction, because it runs when the database just failed. With Redis
  down too, `queue.add` now fails after 2 seconds where it used to wait, so `refundSoon` tries again from
  memory for 2 hours, then logs an error. As before, an api restart in that time loses the refund.
- A cron run that fails is tried again, 3 tries in all. Every cron here is safe to repeat.
- The api and the worker each open one more Redis connection.
- Redis keeps one unused `outbox-cleanup` schedule from before the upgrade. Nothing runs it.
