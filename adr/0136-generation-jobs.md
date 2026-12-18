# 0136. Generation jobs: queue, render threads, storage and bulk outputs

- Status: accepted
- Date: 2026-12-17

## Context

Build item 3.3, second part: bulk and async generation, with the check "10,000-record job within
budget". One PDF now is adr/0135. Per-record sections and the 50,000-page merge are 2.7, not built yet.

## Decision

- **Routes.** `POST /v1/workspaces/:w/jobs` with `{ templateId, environment | version, output: zip |
  merged, records (1 to 10,000), nameField?, fileName? }` starts a job (`content: write`);
  `GET .../jobs` and `GET .../jobs/:id` show status, progress (`done`), pages, size, the error, and a
  15-minute signed `url` once it succeeded.
- **Table** `generation_job` (packages/db, row-level security, forced). The records are not stored in
  it: they are put in storage encrypted (`pii`, `ENCRYPTION_KEY`) and deleted when the job ends.
- **Queue.** The temenos job `render-bulk` on BullMQ (`@temenosjs/bullmq`, prefix `pageloom`) when
  `REDIS_URL` is set, else in memory (tests). The payload is only `{ workspaceId, jobId }`; the handler
  runs with `withTenant`, and a job that already finished is left alone (delivery is at least once). A
  record the engine refuses fails the job for good (`RENDER_FAILED` with the record's index and the
  engine's errors, or `RENDER_TIMEOUT`); other errors are retried (3 tries).
- **Separate worker.** The owner chose a `process: false` option for `@temenosjs/bullmq` (temenos PR 66)
  so the api adds jobs and a worker process runs them. Released in @temenosjs/bullmq 1.1.0: in
  production the api runs with `RUN_JOBS=false` and `bun run --cwd apps/api worker` (`src/worker.ts`:
  the render and webhook jobs, their listeners and the crons, serving only `/health`, `/ready` and
  `/metrics` on `WORKER_PORT`) does the work. `RUN_JOBS` defaults to `true`, so one process still runs
  everything locally and in tests. The worker entry lives in `apps/api` because the jobs are its
  modules; `apps/worker` stays the render library both import.
- **Render threads.** Each record renders on a pool thread (`@pageloom/worker/pool`) with a time limit
  (`RENDER_TIMEOUT_MS`, default 60 s) and a heap limit; a thread that runs over is terminated and
  replaced. One thread per process by default (`RENDER_THREADS`): a render already keeps more than one
  core busy (WebAssembly and the garbage collector), and measured throughput did not grow with threads
  in one process, so throughput comes from more worker processes.
- **Outputs.** `zip`: one PDF per record, named by `nameField` (made safe and unique) or numbered,
  stored without recompression and written to a temporary file as it goes, so memory stays flat.
  `merged`: every record's pages through `mergePdfFiles`, so at most 100 records (its file limit) until
  2.7; more is a 422 `MERGED_TOO_MANY`.
- **Storage.** temenos `storage`: `@temenosjs/s3` when `S3_BUCKET` is set, else local disk. Locally and
  in CI the S3 server is SeaweedFS 4.56 (the owner's choice), in `docker/compose.yml` with its bucket.
  Finished files carry `expiresAt` from the workspace's `pdf_expiry_days`.
- **Subsetter.** `subsetFont` compiled the HarfBuzz WebAssembly module on every call; it now compiles
  it once per wasm file and makes a new instance per call (no state kept between documents). Output
  bytes are unchanged; a one-page render takes about 2.4 times less time.
- **Budget.** `bun run --cwd apps/worker bulk-budget`: 10,000 one-page invoices into one zip on one
  thread in under 300 s, with peak RSS under 600 MB. Measured: 131 s and 238 MB. In CI, time over
  budget is a warning (as `check:bench`); memory over budget fails.

## Consequences

- Deleting expired files and inputs of jobs that never ran needs a scheduled cleanup (with 3.5 or 3.6).
- A job that fails on its last retry for a reason other than rendering stays `running`; the cleanup
  above will mark it failed.
- Billing (3.5) debits on the job's completion, in the same transaction that marks it succeeded.
