# Runbooks

One page per alert: what it means, what to check first, how to fix it, and when to escalate. Alerts
come from `ops/prometheus/pageloom-alerts.yml` (Pageloom's figures) and temenos's rules
(`node_modules/temenos/ops/prometheus/temenos-alerts.yml`: requests, database, queues, memory).

| Alert | Severity | Runbook |
|---|---|---|
| PageloomRefundsHigh | page | [refunds-high.md](refunds-high.md) |
| PageloomRenderSlow | ticket | [render-slow.md](render-slow.md) |
| PageloomRenderFailures | ticket | [render-failures.md](render-failures.md) |
| PageloomWebhooksFailing | ticket | [webhooks-failing.md](webhooks-failing.md) |
| Temenos* (framework) | page or ticket | [framework-alerts.md](framework-alerts.md) |

During any incident follow [incident.md](incident.md). Never paste customer data, keys or PDFs into
tickets or chat: use request IDs, job IDs and debug bundles.
