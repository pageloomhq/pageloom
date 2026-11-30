# 0003. Build order: engine first, backend next, frontend last

- Status: accepted
- Date: 2026-11-30

## Context

Pageloom is built by one developer. The editor, API and HTML renderer all depend on the engine, and layout is
the largest technical risk. Work built on unproven engine contracts would have to be redone.

## Decision

Build in the order of `docs/design/build-plan.md`: foundations (Phase 0), engine (Phases 1 and 2), backend,
HTML and API (Phase 3), studio frontend (Phase 4). A phase starts only when the previous gate passes.

- Phase 0 proves the contracts with one end-to-end slice (`docs/design/contracts.md`, section 9).
- No auth, database or API work before Phase 3; no studio frontend before Phase 4.
- Editor needs inside the engine (such as hit testing, item 1.12) are built with the engine.

## Consequences

- Risky layout and text work is tested early, from the command line and golden tests, without a UI or server.
- The API and editor are built on stable contracts and versioned engine entry points.
- Nothing is usable by a non-developer until late; early feedback is limited to generated PDFs.
- Editing needs may surface late, so engine contracts must account for the editor from the start.

## Alternatives considered

- **Studio first:** needs a temporary preview that differs from the PDF, against "one engine, one truth".
- **All layers in parallel:** contracts change under every layer, which one developer cannot absorb.
- **Backend first:** there is nothing to serve or bill until the engine renders documents.
