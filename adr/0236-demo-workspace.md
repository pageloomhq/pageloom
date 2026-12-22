# 0236. A seeded demo workspace

- Status: accepted
- Date: 2026-12-22

## Context

A new workspace is empty, so showing Pageloom means building something first. The beta needs a
workspace that already looks used, on any deployment, without accounts from outside.

## Decision

- `bun run seed:demo [--url] [--name]` (`apps/api/scripts/seed-demo.ts`) makes a "Harbour Studio"
  workspace with an owner, an editor and a viewer: eight templates in folders (six starters, a report
  with charts and a service agreement for signing), an invoice with two versions, a comment thread, a
  suggestion, a quote waiting for approval, a generated PDF in the archive, a bulk job, a schedule that
  is off, a test form link, a signing request and a test key.
- Everything goes through a running api as those people, so rules, credits and audit events are real
  and the seed breaks when a route does. The database is touched only for the addresses' beta invites
  (adr/0234), their verified state, the plan (Pro) and 5,000 credits.
- The people are at example.com, which never receives mail, and the signers are not mailed.
- No fixed password: `DEMO_PASSWORD`, or a random one printed once. A demo is a real account, so a
  known password would be an open door on a public deployment.
- Nothing is deleted. A name seeded before is left as it is; a new name makes another demo.

## Consequences

- One demo is shared by whoever has its password, and changes stay. Seed another for a clean one.
- Beta users start with their own empty workspace and the first-run checklist (adr/0212), not a copy
  of the demo.
