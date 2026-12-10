# 0060. The benchmark corpus and its budgets

- Status: accepted
- Date: 2026-12-07

## Context

Item 1.13 asks that a typical page takes well under 100 ms (`engine.md`). The performance skill asks for a corpus, per-stage
timings, peak memory and an output hash for each document, a baseline, and a failure when a budget or the baseline is
exceeded. Until now only micro-benchmarks existed (`packages/engine/bench`, `scripts/bench-text.ts`), with no budget.

## Decision

- **Corpus** (`scripts/bench-corpus.ts`), made with the real blocks and fonts, so it lives in `scripts/` with the other tools that
  use `plugins`: `invoice` (the invoice of the golden tests, one page), `invoice-500` (500 rows, 17 pages), `table-60` (60 columns,
  40 rows on a wide page) and `mixed-scripts` (the slice: Latin, Devanagari and Arabic, two pages). The rest of the plan's
  corpus is listed as `pending` in `bench/budgets.json`, each with the item that makes it possible.
- **Warm worker:** fonts are parsed once (a font cache) and the layout cache is not used, so text is shaped in every run.
  Each case runs two warm-up writes and then nine timed ones, the median counts, and each case has a process of its own so
  that memory and compiled code are not shared.
- **What is recorded:** the time to write the whole PDF, the median time of each stage from the render report (adr/0059),
  the largest the process grew to, the SHA-256 of the file (the same in every run, or the run fails) and the page count.
- **Budgets** (`bench/budgets.json`): `invoice` 100 ms, from the design. The others are about three times what was measured
  and are provisional; the design gives no number for them. Memory budgets are 400 to 600 MB.
- **Baseline** (`bench/baseline.json`): the numbers of the last `bench:corpus --save`, with the reason, the machine
  (CPU model and count) and a tolerance of 50% (two runs of the same code differed by up to 20%). A time is compared with
  the baseline only on the same kind of machine; budgets and the output hash apply everywhere. A changed hash fails, so a
  change of output is made in the commit that updates the baseline, with its reason.
- **CI:** a `bench` job runs `check:bench`, and does not block, since runner speed varies. Making it block is a decision
  for when the numbers have been seen on the runner.

## Consequences

- First numbers (i5-8265U, Bun 1.4.5): `invoice` 55 to 62 ms, of which writing the PDF is about 75%; `invoice-500` 410 to 490 ms;
  `table-60` 370 to 390 ms; `mixed-scripts` 105 to 111 ms for two pages. A typical page is therefore under 100 ms,
  about 60% of it on this machine, which is a margin and not "well under".
- The `write` stage (subsetting fonts and writing objects) is where the time goes, so that is where a speed-up would start.
- Baselines taken on one machine mean little on another; the first CI runs will say whether the budgets hold there.

## Amendment (2026-12-10)

`bench` in CI is no longer allowed to fail without effect, and no longer fails on speed. A time over its budget or
over the baseline is a warning on the run (`--timing=warn`); a changed output hash, memory over its budget, or a
missing budget or baseline fails the job, since those are the same on every machine. Timing alone had failed the job
four times in a row on slow runners with identical hashes. The canvas check has a fourth shard: with three, one took
11 minutes of its 15.
