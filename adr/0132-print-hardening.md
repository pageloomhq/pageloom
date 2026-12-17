# 0132. Print hardening before 1.0

- Status: accepted
- Date: 2026-12-17

## Context

The 1.0 security review of `@pageloom/print` found that `limits.timeoutMs` was checked but never enforced,
that HTTP clients could raise the server's limits, that the Node server read whole bodies before checking the
token or its load, that a print had no total budget for decoded pixels, and that some oversized inputs gave a
500 instead of a stable code.

## Decision

- **Timeout:** the printer hands the engine a clock that throws `render.timeout` once `limits.timeoutMs` has
  passed. The engine and writer read the clock at every stage and section for timings, so a long print stops
  between steps with no engine change. The worker pool also terminates a worker still running 5 s past the
  job's timeout and starts a fresh one for the next job.
- **Worker memory:** each worker gets `resourceLimits.maxOldGenerationSizeMb` (`workerMemoryMb`, default
  2048), so one job cannot exhaust the process.
- **Server limits:** `PrintServerOptions.limits` are ceilings (default the library defaults); a request's
  `limits` are lowered to them, and missing ones are set to them.
- **Server bodies:** route, token, load and `content-length` are checked from the headers first; a print's
  slot counts from before its body is read; the body is read up to `maxBodyBytes` and no further, and the
  connection closes after a reply to an unread body. Header and request timeouts are 10 s and 60 s. An empty
  token is refused.
- **Images:** images from the HTML share a budget of 4 × `MOST_PIXELS` decoded pixels per print; the same
  bytes under another source (such as base64 with whitespace) are kept once. Over the budget an image is
  left out with `resource.image_unsupported`, or fails the print when resources are strict.
- **Error codes:** HTML nesting and complexity limits and template size limits fail with `html.too_large`
  (413), not a server error.

## Consequences

Times are measured with the performance clock, so a timeout is not deterministic; output that finishes is
unchanged. A print stuck inside one long step on the calling thread (not a pool) still runs to that step's
end; servers print on a pool.
