# 0059. The render report

- Status: accepted
- Date: 2026-12-06

## Context

Item 1.13 gives every layout a report that logs, repro bundles (`debugging.md`) and the layout inspector can use, and
a benchmark that enforces the speed budget. This covers the report; the benchmark corpus follows in 1.13b.

## Decision

- **Shape:** `LaidOutDocument.report: RenderReport` with the engine version and profile, counts (sections, pages,
  blocks, characters, images, PDF pages, fonts), the font files used (ID, size, SHA-256 if known), `warnings`,
  `adjustments`, and `timings`.
- **Deterministic apart from timings:** everything but `timings` follows from the template, data, resources, options
  and engine version, and does not change with the font or layout cache. It may go into a repro bundle.
- **Timings need a clock the engine does not have:** the engine never reads the clock (CLAUDE.md). `options.clock`
  (`() => number`, in milliseconds, such as `performance.now`) turns timings on; without it `timings` is absent.
  Stages: `resolve` (checking, expanding, loading fonts and resources), `layout` (body blocks), `paginate` (the
  paginator and running boxes), `displayList`, and `write`, added by `writeDocument`. Each is summed over the
  document, and the stages leave out small gaps between them, so they do not add up to the total.
- **Warnings** are the font warnings and, new, the linter's warnings, which were dropped before. `LaidOutDocument.warnings`
  stays the font warnings alone.
- **Adjustments:** the engine reports only what it notices. Now that is text shrunk to fit a box
  (`text-shrunk`, with the smallest scale a block was laid out at, found by watching what each block's text service
  returns). Not yet reported, since the engine does not detect them: keep rules ignored (2.2), images scaled to
  fit (2.2) and text that overflows its box. The report's doc comment says so, so that an empty list is not read as
  "nothing was adjusted".
- **Public API:** the types `RenderReport`, `ReportAdjustment` and `Stage` are exported from `@pageloom/engine`.

## Consequences

- A host that logs `report` without `timings` gets the same text for the same job, so it can compare runs.
- A block that shrinks text in a running header or footer is reported once, however many pages it is laid out for.
- No shipped block shrinks text yet, so `adjustments` is only exercised by a stand-in plugin in tests.

Amended by ADR 0065: `adjustments` now also say when text overflows its box and when a keep rule had to be ignored.
