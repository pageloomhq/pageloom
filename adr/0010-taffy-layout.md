# 0010. Taffy through taffy-layout for stacks and rows

- Status: proposed
- Date: 2026-12-01

## Context

ADR 0001 chose Taffy (WebAssembly) for box layout. Item 0.8 had to show that it runs in Bun and the browser,
measures text through our text engine, and to report how mature the JavaScript binding is.

## Decision

- Use `taffy-layout` 4.0.0, pinned, through its `taffy-layout/wasm` entry. The caller passes the WebAssembly
  bytes to `initLayout`, so the engine fetches nothing.
- Only `packages/engine/src/layout/taffy.ts` imports the binding, so it can be replaced.
- Taffy's rounding is switched off. By default it rounds boxes to whole units.
- Measured widths are rounded up to 1/64 pt and line fitting allows 0.01 pt, because widths cross the
  boundary as 32-bit floats and text must not wrap at its own width.
- Trees are limited to 32 levels, lengths to 14,400 pt, and measure calls to 1,000 plus 500 per text. The
  call limit is a backstop: the shapes tried at 32 levels needed up to about 330 calls per text.
- A text that is the root is placed in a column, so that its height follows the width it gets.
- Sizing that would be ignored is rejected: width or grow on the root, grow outside a row, width with grow.

## Binding maturity (checked 2026-12-01)

| Point | Finding |
|---|---|
| Licence, dependencies | MIT, none |
| Maintenance | One npm maintainer, 26 GitHub stars, 2 open issues; majors 2.0 (January), 3.0, 4.0 (October 2026) |
| Use | About 30,000 npm downloads in the last month; published with attestation |
| Taffy version | Tagged source builds Taffy 0.15.1; 0.16.1 was released 2026-11-30 |
| Size | 635 KB of WebAssembly |

Behaviour to design around:

- An exception or invalid value in the measure callback silently becomes a zero size. We check the values,
  record the error and throw it after layout. The callback cannot stop Taffy.
- Deep nesting is dangerous. In review, about 520 levels trapped WebAssembly, after which every layout failed
  until the process restarted, and measure calls exploded well before that (one text under 200 levels took
  10 s). The depth limit is checked before Taffy sees the tree.
- The types warn that an invalid node ID can trap WebAssembly instead of returning an error.
- Trees, styles and layouts must be freed by hand. Memory stayed flat over 6,000 layouts of 41 nodes.
- The WebAssembly file is not exported by the package, so scripts find it next to the entry module.

## Measured cost

From `bun run bench` (`packages/engine/bench/run.ts`): a stack of rows, each of four equal texts, timed on the
second run. Bun 1.4.5 on a busy 8-core development machine; repeated runs differed by up to 4.5 times, so the
table gives the lowest and highest time seen.

| Rows × words per text | Measure calls | Total | Taffy with sizes already known |
|---|---|---|---|
| 25 × 3 | 600 | 62–214 ms | 6–21 ms |
| 100 × 3 | 2,400 | 231–1,038 ms | 15–85 ms |
| 500 × 3 | 12,000 | 901–1,801 ms | 59–119 ms |
| 100 × 12 | 2,400 | 870–1,390 ms | 14–19 ms |

Taffy asks about each text six times in this shape; the number grows with nesting. Most of the time is text
measurement, because the spike shapes every word and then every growing line again. A typical page must stay
well under 100 ms (`docs/design/engine.md`), so 1.2 must shape a paragraph once and wrap from its glyph
advances, and 1.5 should lay out normal flow (stacks) in our own code, keeping Taffy for rows and grids.

## Consequences

- Bun and headless Chromium wrote identical bytes for the sample (`scripts/serve-spike.ts`; not in CI).
- Upgrading the binding can change layout, so it is an engine change.
- If the binding stalls, the fallback is our own small WebAssembly build of Taffy behind the same module.
- Not covered by the spike: line breaking beyond spaces and bidi ordering over a whole paragraph (1.2); grid,
  alignment, minimum and percentage sizes (1.5); break opportunities and `LayoutBox` (0.10).

## Alternatives considered

- **`taffy-js`, `taffy-wasm`:** no release since January 2026 and little use.
- **`@open-pencil/taffy`:** latest release under 14 days old, built for another project.
- **Our own binding:** adds a Rust toolchain; only worth it if this one fails.
