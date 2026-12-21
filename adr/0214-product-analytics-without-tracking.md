# 0214. Product analytics without tracking

- Status: accepted
- Date: 2026-12-21

## Context

Phase 6 asks for product analytics. We need to know whether new workspaces reach a first PDF, where
they stop, and which features are used. We promise that the data people send is not stored and that
nothing sensitive is logged (trust centre), and the studio is used by our customers' staff, so a
third-party tracker in the studio would need consent banners and a new sub-processor.

## Decision

- No events are collected. Analytics are read from what workspaces already hold: the first
  template, version, production deployment, API key, test usage and live usage, and whether the
  workspace pays now (`modules/analytics`).
- Staff-only `GET /v1/admin/analytics?weeks=1-26` (hidden from the reference) answers counts only:
  weekly cohorts of new workspaces (Monday, UTC) with how many reached each step, the median hours to
  a first PDF, active workspaces and feature use (jobs, schedules, form links, webhooks, delivery
  targets, comments) in the last 30 days. Each workspace is read inside `withTenant`, like the usage
  report, so row-level security holds; no IDs, names or emails leave the module.
- The admin page shows it as a Product section. Front-end performance stays with the RUM beacon
  (adr/0152).

## Consequences

- Nothing to consent to and no new sub-processor; works the same self-hosted.
- No click-level data (which button, which panel). If we need it later, it gets its own ADR with an
  allow-list of event names and no content.
- The report reads every workspace on each call; with many workspaces it needs a nightly roll-up
  table (insert-only), which can come with hosting.
