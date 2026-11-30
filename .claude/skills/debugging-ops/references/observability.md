# Observability

## Request IDs

- Created at the API edge (`req_` + ULID), returned in `X-Request-Id` and in every error body.
- Passed to the queue job, the worker, the engine call (as an option, never inside output), webhooks and audit events.
- Shown in the dashboard request log and the admin panel; customers send this ID with support requests.

## Structured logs (JSON, one line per event)

Always: `time, level, service, requestId, jobId, workspaceId, templateId, templateVersion, engineVersion, event, durationMs`.
Never: payload values, API keys, secrets, image bytes, full HTML.
Levels: `error` (needs action), `warn` (degraded), `info` (lifecycle), `debug` (off in production unless sampled per workspace).

## Tracing (OpenTelemetry)

One trace per request; spans: `api.validate`, `api.enqueue`, `queue.wait`, `worker.prepare-assets`, `engine.resolve`, `engine.layout`, `engine.paginate`, `engine.display-list`, `pdf.write`, `storage.upload`, `webhook.deliver`. Attributes: page count, block count, font count, bytes written.

## Metrics

| Metric | Why |
|---|---|
| Requests and errors by type and endpoint | Error-rate alerts |
| Render time per page (p50, p95, p99) by engine version | Performance regressions |
| Queue depth and wait time | Backlog alerts, autoscaling |
| Worker memory and restarts | Leaks, out-of-memory |
| Render warnings by kind | Silent quality problems (font substitution, shrunk text) |
| Fetch failures and SSRF blocks | Image problems, attacks |
| Billing: usage events versus completed jobs | Billing mismatches |
| Webhook failures | Customer integration problems |

## Error tracking

Sentry (or similar) in api, worker and web, with source maps, release tags matching the engine and app versions, request ID attached, payloads scrubbed.

## Alerts (thresholds set from real traffic before launch)

Error rate above normal; p95 render time above budget; queue wait rising; worker restarts; render warnings spiking for one template; webhook failures for one workspace; usage events not matching completed jobs; engine release error rate higher than the previous version. Each alert links to its runbook.
