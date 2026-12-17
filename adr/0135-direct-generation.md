# 0135. Generating one PDF now

- Status: accepted
- Date: 2026-12-17

## Context

Build item 3.3: generate and workers, streaming, bulk outputs. This record covers the first part, one
PDF now (`POST .../generate`); queued and bulk jobs come in the next part with their own record.
Credits (3.5), data validation and idempotency (3.4) come later.

## Decision

- **Route.** `POST /v1/workspaces/:w/templates/:id/generate` with `{ environment | version, data,
  fileName? }`. The version comes from the same `resolve` as 3.2, so a version this engine cannot render
  is refused (409) and never rendered differently. It needs `content: write` (editors and up), since
  generating will cost credits.
- **One render module** in `@pageloom/worker/render`, used by the api now and by the worker next: the
  built-in plugins, the bundled Noto fonts (`@pageloom/print-fonts-noto/server`), the HarfBuzz subsetter
  and a 64 MB font cache, read once per process. The version's `profile` is passed, and `now` is the
  request time (the engine never reads the clock).
- **Streaming.** `writeDocument` writes into a `TransformStream` that the response returns, with
  backpressure. The response is sent only once `beforeWrite` accepts the laid-out document, so every
  `RenderError` (bad data, missing font, page limit) is a 422 `RENDER_FAILED` listing the engine's errors
  in `details.errors`, before any byte. A failure after the first byte cuts the download off.
- **Limit.** `GENERATE_MAX_PAGES` (default 1,000) pages per direct render, `render.page_limit` past it;
  bodies up to 10 MB. Longer documents and bulk runs go through jobs.
- **New blank templates** list the bundled Noto Sans as their font, so they render as they are.

## Consequences

- Direct renders run on the api's thread. Until they move to the worker pool with a time limit (with
  the jobs part of 3.3), a slow document holds that api instance; the page and size limits bound it.
- Payloads stay in memory and are never logged or stored.
