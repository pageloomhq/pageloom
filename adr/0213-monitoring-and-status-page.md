# 0213. Monitoring, alerts, runbooks and the status page

- Status: accepted
- Date: 2026-12-21

## Context

Phase 6 asks for monitoring and a status page; debugging.md asks for "alerts linked to runbooks".
temenos already serves `/metrics` (requests, database, queues, AI, process) with a Grafana dashboard
and alert rules, but Pageloom had it switched off and counted nothing of its own. Nothing is hosted
yet, so the status page must not depend on a hosting choice.

## Decision

- `/metrics` on in the api and the worker (`ops: { metrics: true }`; `METRICS_TOKEN` as the bearer
  token, passed through Compose).
- Own figures (`apps/api/src/common/metrics.ts`), labels are kinds and codes only:
  `pageloom_pages_total{kind,mode}` (generate, html, form, job; test, live),
  `pageloom_render_seconds{kind}`, `pageloom_refunds_total{kind}`, `pageloom_refused_total{code}`
  (DATA_INVALID, RENDER_FAILED; never charged), `pageloom_webhook_deliveries_total{outcome}`.
- `ops/prometheus/pageloom-alerts.yml` next to temenos's rules: refunds high (page), render slow,
  render failures, webhooks failing (tickets). Each links a runbook in `docs/runbooks/` with what to
  check first and how to fix; `incident.md` is the response process. A test checks every rule's
  severity, runbook and metric names.
- Status page: a static page on the marketing site (`/status`) plus `status.json`, written by
  `scripts/status-probe.ts` from outside the cluster (api `/ready`, the studio, and a real test PDF
  with a test key; slow is degraded, an error is down; `--mock` for builds without hosting).
  Incidents are Markdown files with front matter in `ops/status/incidents/`, published by
  rebuilding the site. The page reloads `status.json` every minute and works when the api does not.

## Consequences

- No new dependencies and no third-party status service; uptime history is the incident list until
  the probe's results are stored somewhere (with hosting).
- Error tracking and traces stay as designed in debugging.md; choosing a vendor comes with hosting.
