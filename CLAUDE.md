# Pageloom

Pageloom: a studio (editor + engine) where templates are JSON (model v2) and the engine turns template + data JSON
into PDFs. Engine first, backend next, frontend last. No browser in production.

Packages use the `@pageloom/` scope; GitHub organization `pageloomhq`.

## Session routine

`docs/STATUS.md` is loaded at session start: use `/resume` to plan from it, and finish every session with
`/handoff`. Prefer the pageloom-dev MCP tools (`design_section`, `plan_status`, `check`, `render`, `golden`,
`pagination_trace`, `bench`) and the subagents (explorer, test-runner, reviewer, design-lookup) over reading
many files or long logs. Details: `docs/dev-acceleration.md`.

## Read only what the task needs

- Design index: `docs/design/README.md` → open only the topic file(s) named for the task.
- Build order and checks: `docs/design/build-plan.md` (IDs like 1.4). Session prompts: `docs/steps.md`.
- Specs with more detail: `docs/specs/` (design files win on conflict). Ideas only: `docs/feature-backlog.md`
  (never build a backlog item unless it is in the design).
- Current track: print-first (docs/design/print-first-track.md). @pageloom/print spec: docs/specs/print-package.md.

## Hard rules

- Portable packages (`core`, `display-list`, `pdf`, `engine`, `html`, plugins except panels): no React, `node:*`, `bun:*`.
- Dependencies follow `docs/design/contracts.md`: core and display-list are leaves; pdf only on display-list;
  the engine never imports plugin implementations; only api/worker import db. Contracts change only with an ADR.
- One engine, one truth: everything goes through the display list; the PDF writer and canvas never compute layout.
- Deterministic output: no clock or randomness in the engine; same inputs give identical bytes.
- Units are points. Money and credits are integers. Usage, ledger and audit tables are insert-only.
- Expressions use jsep plus our evaluator; user patterns use re2js; never eval or RegExp on user input.
- Every URL fetch goes through the SSRF-safe fetcher. Never log keys, secrets, payloads or image bytes.
- Invalid or rejected requests are never billed.
- No new dependency without approval; pinned versions; nothing younger than 14 days.
- Only content placed in a document is a block plugin; tools follow `docs/design/extensions.md`.
- Hard-to-reverse choices get an ADR in `adr/`. The engine is TypeScript (ADR 0001); never propose a Rust
  rewrite or a second engine; a single-module port needs a benchmark and a new ADR.

## Skills (load the matching one)

build-step (any build item) · template-format (model v2, builder, commands, JSON) · pdf-engine (engine,
pagination, PDF writer, golden tests) · data-validation · math-chem · images-assets · html-renderer ·
api-backend (Phase 3+ only) · debugging-ops (any bug, incident or
debuggability feature) · plugin-authoring (any new or changed block type) · performance (anything slow or on a hot path) · rich-text-editor (typing, cursor, selection, paste,
formatting in document mode) · print-package (PR.* items) · mcp-server (OT.1).

Commands: `/next-step`, `/check`, `/adr <title>`, `/golden-review`, `/debug <id>`, `/postmortem`, `/new-block <name>`, `/bench`, `/handoff`, `/resume`, `/print-status`.

## Commands

Bun workspaces + Turborepo monorepo (setup: `docs/design/architecture.md`, "Monorepo setup").

```bash
bun install
bun run lint && bun run typecheck && bun run test     # or /check
bun run generate <template.json> <data.json> <out.pdf>
docker compose -f docker/compose.yml up -d
```

## Working style

Be concise. Plan first and wait for approval on non-trivial work. Show only changed code; never repeat
unchanged code or summarize what you just did unless asked. Keep command output short (quiet test
reporters, stop at first failure). Ask before reading large files or whole folders.
