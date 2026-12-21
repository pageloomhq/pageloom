# 0150. Security review and load test (Phase 3)

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.14 closes Phase 3: a security review of the backend (3.1–3.13) and a load test before
the developer beta.

## Security review

Checked: isolation between workspaces (RLS on every tenant table, ids from bodies looked up under
the tenant, keys of another workspace refused), API key scopes and test keys, SSRF (every outbound
fetch goes through `@pageloom/net`), limits, billing, secrets in logs and storage, signed links, and
the public API reference. Found and fixed:

- **High: one Idempotency-Key gave free PDFs for any later request.** A direct generation's charge
  was found by its key alone, so a new body under a paid key replayed free (and `_` in a key acted
  as a LIKE wildcard). The charge source is now `generate:key:<sha256(key)>:<sha256(request)>`,
  where the request is the route, template, resolved version and body. The same request replays
  free. Another request under a used key is `422 IDEMPOTENCY_KEY_REUSED`, on any route. Sources hold
  only hex, so LIKE patterns are exact.
- **Medium: parallel jobs could overdraw credits.** A job now needs credits for its records plus
  the records of every queued or running job, checked under the workspace's credit lock inside the
  transaction that adds it. A job can still run past the balance by its own pages beyond one per
  record (adr/0138).
- **Medium: free requests could fetch for a long time.** Each document has a fetch budget: 200
  links, 60 seconds and 100 MB in all (jobs: up to ten budgets). HTML images count too. Past it the
  request is `IMAGE_REJECTED`, unbilled.
- **Medium: a client that dropped the connection got its credits back.** The render now finishes
  when the client goes away and is charged; a retry under the same key replays it free. Only an
  engine failure refunds.
- **Low:** the platform admin grant route is hidden from `/docs`.

Accepted for now: copied pages (`prepend`/`append`) are free and test keys may use them, because
they are the workspace's own uploads. Job error rows keep the engine's messages. Because temenos has no final-failure hook yet
(reported upstream), a cron (`fail-stuck-jobs`, every 15 minutes) fails a job still `running` two
hours after it started, with `JOB_ABANDONED`, deletes its records and sends `job.failed`.

Update (temenos 1.9): the render job's `onFailure` now fails the job with `JOB_FAILED` as soon as
its last try throws (records deleted, `job.failed` sent, nothing charged). The cron stays for a
worker that died mid-try.

Update (temenos 1.10): `onFailure` also runs when BullMQ gives a job up because its worker died
mid-try twice (the stall limit). The render job then fails at once with `JOB_ABANDONED`. The cron
stays as the backstop for a crash before `onFailure` runs.

## Load test

`apps/api/scripts/load-test.ts` (`bun run load-test`) drives a running api over HTTP and fails on any
non-2xx answer or any charge that differs from the pages made. Setup: one 4-core container running
the api (production mode, Redis, SeaweedFS, one render thread), Postgres 16 and the load generator:

| Scenario | Requests | Concurrency | Req/s | p50 ms | p95 ms | p99 ms |
|---|---|---|---|---|---|---|
| generate 1 page | 400 | 16 | 52 | 301 | 362 | 386 |
| generate replays (free) | 100 | 16 | 65 | 239 | 295 | 307 |
| generate report (9 pages) | 40 | 8 | 5.4 | 1488 | 1796 | 1865 |
| validate with layout | 400 | 32 | 539 | 57 | 72 | 80 |
| html/render | 200 | 16 | 28 | 568 | 664 | 696 |

A 1000-record zip job finished in 13.8 s (73 records/s). Every answer was 2xx. Credits taken were
exactly 400 for 400 keys, 360 for 360 report pages and 1000 for the job's 1000 pages.

## Consequences

- Rendering is bound by CPU: throughput grows with api and worker processes (adr/0136), not with
  concurrency in one process.
- The SDK retries `409 IDEMPOTENCY_IN_PROGRESS`.
- A pen test before the public launch is still planned (Phase 6).
