# 0191. Self-hosting images, Compose and Helm

- Status: accepted
- Date: 2026-12-20

## Context

5.12b asks for a way to run Pageloom on a customer's own machines: images, a Compose file for one
server and a Helm chart for Kubernetes. ADR 0190 gives the licence and `DEPLOYMENT_MODE`. Nothing is
published yet (Akhil asks first for every publish).

## Decision

- Two images, built from the repository root (`docker/self-host/`):
  - `api.Dockerfile`: Bun 1.5.0 Alpine, pinned by digest; production dependencies only
    (`--frozen-lockfile --ignore-scripts`); runs as `bun`; `DEPLOYMENT_MODE=self-hosted`,
    `RUN_JOBS=false`. The same image runs the API (`bun apps/api/src/main.ts`), the worker
    (`bun apps/api/src/worker.ts`) and migrations. Files go to `/data/files` unless S3 is set.
  - `web.Dockerfile`: builds the studio with Vite, then serves `dist` with a small Bun server
    (`web-server.ts`): SPA fallback, `/healthz`, path traversal refused, and `/v1/`, `/api/` and
    `/docs` proxied to `API_URL` keeping the Host header (temenos's CSRF check compares Origin
    with Host). One origin, so no CORS setup.
  - An optional build secret `ca` adds a CA bundle for builds behind a TLS-inspecting proxy.
- `docker/self-host/compose.yml`: Postgres 18.6, Redis 8.8.4, a one-off `migrate` service (owner
  role), api, worker and web; `init-roles.sh` makes the `pageloom_app` role; settings from `.env`
  (`.env.example`). Only the web port is published.
- `deploy/helm/pageloom`: api, worker, web Deployments, a migrate Job as a pre-install/pre-upgrade
  hook, a kept files PVC (or S3), optional Ingress; secrets come from one existing Secret
  (`existingSecret`), never from values. Postgres and Redis are the customer's own.
- Helm templates are not YAML, so biome skips `deploy/helm/*/templates`; `helm lint` checks them.

## Consequences

- Checked locally: the Compose stack signs up, publishes a starter and generates a PDF; `helm lint`
  and `helm template` pass.
- The mock mail, AI and payment providers refuse production, so a production self-hosted stack
  needs real providers (still mocked by Akhil's choice); `PAGELOOM_NODE_ENV=development` runs the
  stack with mocks for trials.
- Gaps: the api image is 801 MB (fonts and engine assets); rate limits see the proxy's address
  until a trusted-proxy setting exists (a security setting, so Akhil decides); no image registry or
  signing for these images yet; no Postgres/Redis subcharts.
