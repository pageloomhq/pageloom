# 0110. Batch printing on a worker pool

- Status: accepted
- Date: 2026-12-16

## Context

PR.10b: the spec (section 12) asks for `printMany(jobs, { concurrency })` on a worker pool in the server
entry, so a batch uses every core while each print stays single-threaded and deterministic.

## Decision

- `src/pool.ts` (server only): `createPrintPool({ size })` with `print(options)` and `close()`, and
  `printMany(jobs, { concurrency })`, which makes a pool of at most `jobs.length` workers, prints every job and
  closes it. Results come back in job order as `{ ok, result }` or `{ ok: false, error }`, so one failed job
  does not stop the others. Default size: cores minus one, at least 1; at most 64.
- Workers are `node:worker_threads` (Bun and Node), started on first use. Each holds its own default printer,
  so fonts, the subsetter and caches load once per worker. A PDF that owns its buffer is transferred, not
  copied. Errors cross as plain data and are rebuilt as `PrintError` with code and path.
- Jobs holding functions (data `helpers`, `images.fetch`) cannot be cloned to a worker: they take a slot but
  print on the calling thread with the same printer setup, so the bytes match `printHtml`.
- A worker that exits fails its job; the next job starts a fresh worker. `close()` waits for running jobs.
- `defaultPrinter` moves to `src/default-printer.ts`; check-deps lists print's server-only files. The
  bundle ships `worker.js` beside the server code.

## Consequences

- Memory grows with the pool: each worker keeps its own font caches (no sharing across threads).
- No per-job timeout or cancel yet (`timeoutMs` is still not enforced); a stuck job holds its worker.
