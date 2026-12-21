# Framework alerts (Temenos*)

temenos's rules watch requests, the database, job queues and processes. Each alert's description
says where to look; for Pageloom:

| Alert | Pageloom notes |
|---|---|
| TemenosHighErrorRate, TemenosInstanceDown | Page. Check the last release and roll back first. The studio's proxy makes every studio call a request to the api. |
| TemenosSlowRequests, TemenosRequestsPilingUp | Usually renders: see [render-slow.md](render-slow.md). |
| TemenosDatabase* | Each render holds no transaction while it lays out; a full pool points at a slow query or a stuck migration. |
| TemenosJobsPilingUp, TemenosJobsLate | Queue `render` is bulk jobs; `deliver` and `deliver-webhook` follow them. Scale the worker. |
| TemenosJobsFailing | Jobs fail after their last try with `JOB_FAILED`; look at the job's error in the admin job view. |
| TemenosMemoryHigh, TemenosRestarting | Large documents and pictures use memory; check the worker's limits. |

Load both rule files in Prometheus, and import `node_modules/temenos/ops/grafana/temenos.json` for the
dashboard.
