# 0138. Credits, usage events and entitlements

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.5: keys, entitlements, metering, ledger, prepaid credits. Check: billing exactly once
under failures. `backend.md`: each successful page is one usage event and one debit; failed, invalid
and dry runs are free; prepaid credits; entitlements through `can(org, feature)` and
`limit(org, name)`; one `DEPLOYMENT_MODE` switch. Payments (purchases, auto top-up) and webhooks
(low-balance alerts, 3.7) come later. API keys are a separate PR.

## Decision

- **Ledger** `credit_ledger` (insert-only, row-level security): `workspace`, `amount` (integer,
  signed), `kind` (`grant`, `debit`, `refund`, `adjust`), `source` (`generate:<request>`,
  `job:<id>`, `grant:<id>`), `created_at`. A unique index on `(workspace, kind, source)` makes a
  second debit or refund of the same source impossible, whatever retries happen. The balance is the
  sum of the workspace's rows.
- **Usage** `usage_event` (insert-only, unique per source): one row per finished generation or job
  with pages, weight (1 for designed pages; HTML and AI later), credits, test or live, template and
  version. A job's is written in the same transaction as its debit; a direct generation's when its
  PDF is complete.
- **Insert-only** is enforced by a trigger that refuses updates and deletes (a workspace's deletion
  still cascades).
- **Direct generate.** After layout (pages known) and before the first byte, one transaction takes
  the workspace's credit lock (a transaction advisory lock), refuses with `402 CREDITS_EXHAUSTED`
  when the balance is below the pages, and writes the debit under `generate:key:<Idempotency-Key>`
  (a fresh id without a key). When the PDF is complete the usage event is written; when it is not
  (an engine error, or the client went away) a `refund` of that source is written. Invalid data, dry
  runs and layout failures never reach the debit. The same key again is free while its debit stands;
  after a refund, a retry is charged under `<source>~<n>`.
- **Jobs.** Queuing needs a balance of at least one credit per record. The job's actual pages are
  debited once, in the transaction that marks it succeeded (unique by job id, so a retried
  completion cannot charge twice). A job may take the balance below zero by its own overrun; a
  negative balance refuses new generation with 402.
- **Entitlements** (`apps/api/src/common/entitlements.ts`): plans Free, Starter, Pro, Business and
  Enterprise defined in code; `workspace_settings.plan` (Free by default); `can(workspace, feature)`
  (`liveKeys`, used by API keys) and `limit(workspace, name)` (`jobRecords`: 100 on Free, 1,000 on
  Starter, 10,000 above; more is `403 PLAN_LIMIT`). `DEPLOYMENT_MODE` is `cloud` (plans from the
  database); `self-hosted` (signed licence file) comes with the self-hosting work.
- **Credits in** until payments exist: `STARTING_CREDITS` (default 100) when a workspace is made,
  and `POST /v1/admin/workspaces/:w/credits` for platform admins. Every grant is a ledger row.
  `GET .../credits` (balance, plan, latest rows) and `GET .../usage` are for any member.

## Consequences

- Exactly-once charging rests on the database (unique source per kind, one transaction), not on
  Redis or the queue.
- A direct generation whose client disconnects mid-stream is refunded, like any unfinished one.
- Balances are a sum; when that is slow, add a snapshot table without changing the ledger.
