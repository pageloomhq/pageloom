# 0001. Engine language: TypeScript with WebAssembly cores

- Status: accepted
- Date: 2026-11-30

## Context

The engine (text, layout, pagination, PDF writing) is the most performance-sensitive part of Pageloom and
must run in the browser (editor preview) and on the server (generation) with identical output. Options
considered: TypeScript with WebAssembly libraries; a Rust core compiled to WebAssembly and native code; or
both engines side by side.

## Decision

Build the engine in **TypeScript**, using **HarfBuzz (harfbuzzjs)** for shaping and subsetting and **Taffy
(WebAssembly)** for flex and grid layout. One engine only, running in a browser Web Worker and in Bun workers.

## Consequences

- One language across the product; easier for the owner to understand, review and debug in production.
- Performance depends on the design in `docs/design/engine.md` (Speed risks and fixes): pre-measured text,
  batched WebAssembly calls with typed arrays, caching, template compilation, compact data structures,
  streaming and warm parallel workers. These are requirements, not optional optimizations.
- Our own PDF writer and parser are written in TypeScript.
- A single module may be ported to Rust and WebAssembly later only if a benchmark proves it necessary, behind
  the same interface, with a new ADR. A full rewrite or a second engine is out of scope.

## Alternatives considered

- **Rust engine core:** faster by design and backed by mature crates (rustybuzz, taffy, krilla), but a second
  language with a steep learning curve for a solo owner. Kept as a per-module escape hatch.
- **Both engines:** rejected; doubles the hardest work and makes identical output across engines a permanent
  burden.
