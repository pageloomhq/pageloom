# 0111. The HTTP print server and Docker image

- Status: accepted
- Date: 2026-12-16

## Context

PR.10c: the spec (sections 2 and 17) asks for `createPrintServer(options)` and a Docker HTTP server with
OpenAPI, health checks and metrics, as a drop-in for browser-based PDF services.

## Decision

- `src/http.ts` (server only): `createPrintHandler(options)`, a web-standard `Request → Response` handler
  (works with `Bun.serve` and Deno), and `createPrintServer(options)`, which serves it with `node:http`.
  Both print on the worker pool (ADR 0110). Options: `workers`, `pool`, `token`, `maxBodyBytes` (12 MB),
  `maxPending` (100).
- Routes: `POST /v1/print` takes JSON print options or a bare `text/html` body and returns the PDF
  (headers `x-pageloom-pages`, `-hash`, `-warnings`), or JSON with the PDF in base64 when the client accepts
  JSON. `GET /health` (no token), `GET /metrics` (Prometheus text), `GET /openapi.json` (OpenAPI 3.1).
- Errors are JSON `{ error: { code, message, path? } }` with a status per code: 400 options and parse
  errors, 401 token, 413 body, 422 resources and page limit, 503 busy, 504 timeout, and 500 with no detail
  for anything unexpected. Bodies over the limit are dropped as they arrive.
- The token compares in constant time and comes from `PAGELOOM_PRINT_TOKEN` in the CLI, never a flag.
  Nothing from a request is logged. The server never fetches: remote images stay missing, as in the CLI.
- CLI `pageloom-print serve [--port] [--host] [--workers]`, until SIGINT or SIGTERM.
- `docker/print-server/Dockerfile` runs the bundled package on Node 22.23.1 slim, pinned by digest, as user
  `node`, with a health check. CI job `print-server` builds it, prints through it and checks the token.

## Consequences

- No `/v1/merge` yet, no per-request timeout (`timeoutMs` still not enforced), no TLS (put a proxy in front).
- The image is not published; publishing and signing wait for the user's go, as npm does.
- The base image moves only when the digest is updated by hand.
