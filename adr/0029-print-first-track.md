# 0029. Print-first track: ship @pageloom/print before the studio

- Status: accepted
- Date: 2026-12-03

## Context

Pageloom's full build is 15–19 months solo. HTML-to-PDF needs only the engine, the native HTML renderer and
the PDF writer, which are built first anyway.

## Decision

After Phase 1, build only Phase 2 items 2.1–2.5, then HTML renderer N0–N4, then `@pageloom/print` (PR.1–PR.6),
and release it as a standalone 0.x package. Resume the rest of Pageloom afterwards
(`docs/design/print-first-track.md`).

## Consequences

- A product reaches users in about 7–9 months instead of 15–19; revenue and real-world feedback earlier.
- The engine is tested on real customers' HTML before the studio depends on it.
- Studio, backend and some Phase 2 features start later; nothing already built is discarded.
- The print package's public API must stay free of Pageloom concepts so it remains standalone.
- Contracts: `@pageloom/print` depends only on core, display-list, pdf, engine and html; among apps and packages,
  only `apps/api` and `apps/worker` may later depend on it.
