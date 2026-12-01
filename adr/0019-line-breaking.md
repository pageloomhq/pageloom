# 0019. Our own line breaking

- Status: accepted
- Date: 2026-12-01

## Context

Item 1.2 breaks lines by Unicode's rules (UAX #14). `docs/design/architecture.md` named the `linebreak`
package. Its newest release (2.1.0) was two days old, which our rules forbid; 2.0.0 was a rewrite of the same
month and 1.1.0 dated from 2022. The newest names Unicode 18.0, where our script tables are 17.0. The versions
of 2.0.0 and 1.1.0 were not checked.

## Decision

- `packages/engine/src/text/break.ts` implements UAX #14 for Unicode 17.0, untailored.
- `scripts/generate-unicode.ts` makes its table from the files in `assets/unicode`.
- Unicode's `LineBreakTest.txt` is committed and run in full by the engine's tests.
- No dependency is added.

## Consequences

- One Unicode version decides scripts and line breaks, and a new version updates both.
- The rules are ours to keep up with new versions.
- South East Asian scripts (Thai, Lao, Khmer, Myanmar) need dictionaries, which this does not have; they break
  only where other rules allow. Dictionaries are a later decision.
- The test file adds 3 MB to the repository.

## Alternatives considered

- **The `linebreak` package:** less work, but another dependency, and its Unicode version would move apart from
  that of our script tables, which we choose.
- **`Intl.Segmenter`:** its answers depend on the runtime, which breaks determinism.
