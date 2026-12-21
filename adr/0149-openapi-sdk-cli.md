# 0149. OpenAPI document, TypeScript SDK and CLI

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.13: OpenAPI, docs site, SDK, CLI and local preview, checked by "a new developer
succeeds from the docs". temenos serves an OpenAPI document of the app at `/docs/json` (and a
reference page at `/docs`), off in production by default. `packages/sdk` was empty.

## Decision

- **OpenAPI:** the reference is served in production too (`docs.enabled: true`, version `1.0.0`).
  `bun run openapi` writes it to `docs/api/openapi.json` with `tmn openapi --out`, and CI fails when
  the committed file differs from the routes (`tmn openapi --check`, temenos 1.10, which lists the
  operations added, removed and changed; before 1.10, `git diff --exit-code` after `bun run openapi`).
  (Until temenos 1.8, `tmn openapi` cut off documents this large, so `apps/api/scripts/openapi.ts`
  asked the app itself; it was removed with the move to temenos 1.9.)
- **SDK (`@pageloom/sdk`):** a hand-written, dependency-free client on `fetch`, `FormData` and Web
  Crypto, so it runs in Node 20+, Bun, Deno, workers and browsers.
  - Resources: `templates` (CRUD, publish, deploy, rollback, resolve, validate, generate, import),
    `html` (render, validate), `jobs` (create, get, list, `wait`, `download`), `assets` (upload,
    import, list, `all()` pages, content, delete), `fonts`, `credits`, `webhooks`.
  - Every POST carries an `Idempotency-Key` (random unless given), so the SDK retries POSTs, GETs
    and DELETEs on network failures, 429 and 502-504 (twice by default, honouring `Retry-After`)
    without running or charging twice. PUT and PATCH carry revisions and are never retried.
  - Errors are `PageloomError` (status, stable `code`, `details`, `fields`, `requestId`) or
    `PageloomConnectionError`. PDFs come back with their file name and the
    `x-pageloom-warnings` list.
  - `verifyWebhook(body, header, secret | secrets)` checks `pageloom-signature` (adr/0140) with a
    5-minute tolerance.
  - `baseUrl` is required until the hosted API has its address.
  - Types are written by hand next to the routes they mirror; `apps/api/test/sdk.test.ts` runs the
    SDK against the real api, so a change of shape fails CI.
- **CLI (`pageloom`, in the SDK package, Node or Bun):** `generate`, `validate`, `render`,
  `preview`, `jobs create|get`, `templates list|get`, `import`, `assets upload|list`, `credits`.
  Key, workspace and address come from `PAGELOOM_API_KEY`, `PAGELOOM_WORKSPACE_ID` and
  `PAGELOOM_BASE_URL`. Exit codes: 0 done, 1 refused or invalid, 2 usage.
- **Local preview:** `pageloom preview <document>` renders an HTML document (with `--css` and
  `--data`) and renders again whenever one of its files changes. With a test key it is free (pages
  marked TEST). Previewing designed-template drafts comes with the studio (Phase 4).
- **Docs:** the developer guide is Markdown in `docs/api/` next to the OpenAPI file. Hosting it
  (and the reference) on a public site is a publishing step and waits for the owner.

## Consequences

- The SDK is licensed Apache-2.0 (the owner's choice, 2026-12-19). It is published to npm with the
  developer beta, after the owner's approval; it stays `private` until then.
- Other languages can generate clients from `docs/api/openapi.json`.
- The OpenAPI document repeats the error answers in every operation (about 1 MB); temenos may later
  move them to shared components.
