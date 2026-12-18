# 0139. Audit log with a hash chain

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.6. Check: every mutating route audited. `backend.md`: every change and security event
with actor, target, before/after, IP and request ID; same transaction; insert-only; hash-chained per
workspace and sealed daily to write-once storage; filter, export, stream; up to 7 years.

## Decision

- **Table** `audit_event` (row-level security, insert-only by the trigger of adr/0138): `seq` (per
  workspace, from 1), `action` (`template.published`, `member.role_changed`, ...), actor (`user`,
  `admin` for a platform admin acting on a workspace, `system`), target type and id, `changes`
  (changed fields only, `{ field: { before, after } }`), IP, request ID, time (milliseconds),
  `prev_hash`, `hash`.
- **Chain.** `hash = sha256(prev_hash + canonical([seq, action, actor, target, changes, ip,
  requestId, createdAt]))`, object keys sorted; the first event chains to 64 zeros. A transaction
  advisory lock per workspace orders writers. `audit()` (`apps/api/src/common/audit.ts`) runs in the
  caller's transaction, so the change and its event commit together.
- **What is audited.** Every `/v1` route that changes data: settings, template create, draft (its
  revision only), publish, deploy, rollback, job start (counts, never records), admin credit grants
  and starting credits. Better Auth's workspace changes through its organization hooks: invitation
  created or cancelled, member joined, role changed, member removed, workspace renamed. Two-factor
  turned on or off is a security event in each of the user's workspaces. Generation and dry runs
  write no event: usage and the ledger record generation (adr/0138). A test lists every mutating
  route with its action or the reason it has none, so a new route fails until it is listed.
- **Request details.** temenos keeps the request ID and client address but does not export them, so
  an `onRequest` hook mirrors them into our own async context for `audit()`.
- **API** (owners and admins, permission `audit:read`): `GET .../audit-events` (filters action,
  actor, target, time; `before` cursor; 100 a page), `GET .../audit-events/export` (JSON lines,
  streamed), `GET .../audit-events/verify` (recomputes the chain, names the first broken event).
- **Seal.** A daily cron (`seal-audit-log`, 00:15 UTC) writes each workspace's last `seq` and `hash`
  of the day before to `audit_seal` (insert-only) and a JSON file under `audit-seals/` in storage.
  In production that bucket has object lock (write-once) with 7-year retention: a bucket setting.

## Consequences

- Anyone who can write the database can append a row but not rewrite history unnoticed: a changed
  or forged event breaks `verify`, and seals outside the database pin each day's end.
- Deleting a workspace deletes its events (the foreign key cascades); its seals in storage remain.
- Streaming events to customers (SIEM) comes with webhooks (3.7).
