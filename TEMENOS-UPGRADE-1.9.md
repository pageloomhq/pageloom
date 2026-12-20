# temenos 1.9 follow-ups (branch `temenos-1.9`, 2026-12-20)

Branch on `origin/main` 377a56b, opened as a pull request; not merged or deployed.

## Where the upgrade stands

PR #200 (186d427, "…(5.2), temenos 1.9") already moved Pageloom to temenos 1.9.0:
- **temenos** 1.6.0 → 1.9.0
- **`@temenosjs/bullmq` and `@temenosjs/redis`** 1.1.0 → 1.2.0
- **drizzle, better-auth, api-keys and s3** were already the latest
- **Audit log** reads the request with `currentRequest()`
- **Render job** has `onFailure`, and the stuck-job cron stays as a backstop for crashed workers

`bunfig.toml` keeps the 14-day `minimumReleaseAge`. Its excludes list only `temenos` and the six
`@temenosjs/*` packages Pageloom uses.

A first attempt at the upgrade was cut from an out-of-date local `main` (4.2) and duplicated #200. It is kept
as local branch `temenos-1.9-based-on-4.2` (593922d) for reference only.

## Changes on this branch

0. **temenos 1.9.0 → 1.9.1** in `apps/api` and `packages/db`, published 2026-12-20 15:22 UTC. Every
   `@temenosjs/*` plugin was already the latest, and 1.9.1 has the same dependencies, so `bun.lock` changed
   only the `temenos` entries.

   What 1.9.1 changes: string-coercing types (`t.Numeric()`, `t.Integer()`, …) no longer carry a filler
   `default`. The changelog says that makes requests faster with no behaviour change. In Pageloom's
   committed `docs/api/openapi.json`, 195 `"default": 0` lines on integer-as-string branches disappear (on origin/main 377a56b) and
   nothing else changes. Every default Pageloom sets itself (`File`, `starter`, `credits-1k`, `false`,
   `month`, …) is still there. The regenerated document is part of this commit.

1. **OpenAPI.** Since temenos 1.8, `tmn openapi` no longer cuts off large documents, so
   `apps/api/scripts/openapi.ts` was deleted. `bun run openapi` is now `tmn openapi --out
   ../../docs/api/openapi.json`. CI checks it with `bun run openapi && git diff --exit-code --
   ../../docs/api/openapi.json`, because `tmn openapi` has no `--check`. adr/0149 is amended to match.
2. **`rum.test.ts`.** The `expect(...).rejects` on the UPDATE was not awaited. `cleanup()` could delete the
   row first, so the UPDATE touched no row and the insert-only trigger never fired. It failed every run here
   and is now awaited.

## Checks run

Postgres from `docker/compose.yml` on port 55433, with all migrations applied; Redis on 6379.

| Check | Result |
| --- | --- |
| `bun run openapi`, then `git diff --exit-code` | on 1.9.0: identical. On 1.9.1: only the 195 removed filler defaults, so the file was regenerated and committed |
| `bun run lint` | ok (warnings only), on 1.9.0 and on 1.9.1 |
| `bun test` in apps/api, with the database | on 1.9.0 (186d427): 219 pass, 1 skip, 0 fail. On 1.9.1 rebased on 377a56b: 232 pass, 1 skip (split-worker, which needs `RUN_JOBS=false`), 0 fail |
| `tmn doctor` (1.9.1) | exit 0 |

## Open: worker typecheck on this machine

`tsc` in `apps/worker` fails here with `Property 'on'/'off' does not exist on type 'Worker'` in `src/pool.ts`
and `src/assets/cleaner.ts`. The `interface Worker extends InternalEventEmitter<…>` merge in `@types/node`
26.6.11 fails silently, because `skipLibCheck` hides why.

This does not look like a problem in the repo:
- CI installs the same lockfile, the same TypeScript (6.0.3) and the same worker code.
- CI last typechecked the worker from scratch on 2026-12-18 and passed. Runs since then reuse turbo's cached
  result.
- The local difference is Bun 1.5.0 instead of the pinned 1.4.4.

Through turbo, the failure stops `bun run test` before the api tests here. No repo change is made for it;
the next step is to check with Bun 1.4.4 on this machine (left to Akhil).

## temenos rough edges (no temenos bug found)

1. **Status-code change listed as a patch fix in 1.9.0.** A POST that sets `set.status = 200` now answers
   200, not 201. Repro: `routes('/x').post('/', ({ set }) => { set.status = 200; return {} })` gives 201
   before 1.9.0 and 200 on 1.9.0. Clients or tests that relied on 201 change behaviour; the release notes
   should say so under "Upgrading".
2. **`tmn openapi` has no `--check`.** `tmn openapi --check` fails with `Unknown option '--check'` (exit 2).
3. **`tmn upgrade --codemods` misses new APIs.** It reports nothing to change without pointing to the APIs
   that replace common workarounds: `currentRequest()` and `onFailure`.
4. **Stalled jobs.** It is not documented whether `onFailure` runs for a job that BullMQ fails as stalled
   (worker killed mid-job). Untested; Pageloom keeps its cron for that case.
