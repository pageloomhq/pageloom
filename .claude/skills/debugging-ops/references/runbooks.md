# Runbooks

Each alert or symptom: check, likely causes, actions. Mitigate first if many customers are affected.

| Symptom | First checks | Likely causes | Actions |
|---|---|---|---|
| Error rate up | Errors by type, last deploy, engine release | Bad deploy, dependency outage, malformed input wave | Roll back deploy or engine; if one workspace, contact them |
| Render time up | Traces by stage and engine version | Engine regression, huge templates, cold caches, CPU limits | Roll back engine; check largest jobs; scale workers |
| Queue backlog | Queue depth, worker count and restarts | Too few workers, stuck jobs, one bulk job flooding | Scale; requeue stuck jobs; apply per-workspace limits |
| Worker restarts or out of memory | Memory per job, page counts | Non-streaming path, leak, huge images | Find job via trace; capture bundle; enforce limits |
| "My PDF looks wrong" | Request ID → template version, engine version, render report | Template change, engine change, data change | Repro bundle; compare with previous versions; inspect |
| Missing characters (boxes) | Text report | Font lacks glyphs, fallback chain missing a script | Add fallback; fix font upload; regression test |
| Layout changed after release | Engine release diff for the template | Missing compatibility profile | Pin template to previous engine; add profile; corpus diff |
| Webhooks failing | Delivery log for the workspace | Customer endpoint down or rejecting signatures | Inform customer; replay after fix |
| Billing mismatch | Usage events versus completed jobs | Retries, idempotency bug, crashed transaction | Reconcile from ledger; fix; credit customers |
| SSRF blocks spike | Fetch logs by workspace | Attack or misconfigured customer URLs | Rate limit; contact customer; review allowlist |
| Determinism check fails | Two runs' display list diff | Clock, randomness or unordered iteration crept in | Block release; fix source of nondeterminism |
