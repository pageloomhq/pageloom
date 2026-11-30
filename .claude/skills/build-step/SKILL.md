---
name: build-step
description: Use for every build-plan item: plan first, load only the needed design section and skills, test, verify, commit with the item ID.
---

# Carrying out one build step

The build order and prompts live in `docs/design/build-plan.md` (items and checks) and `docs/steps.md` (prompts); the design lives in `docs/design/` (index: README.md).
Each step must leave the repo green and end in one commit.

## 1. Orient

- Identify the step and its phase. Refuse to start work that belongs to a later phase
  (no auth, database or API before Phase 3; no frontend before Phase 4) and say why.
- Load the skills the step names (`pdf-engine`, `template-format`, `data-validation`, `api-backend`).
- Read only the design file(s) the step needs, from `docs/design/README.md`. Quote the rule you rely on when it matters.

## 2. Plan (then stop)

Present, in this order:
1. Goal in one sentence and the output the user can check (a file path, a command, a test).
2. Files to create or change, grouped by package. Flag anything outside the step's package.
3. Tests to write, at the right level (unit, property, golden, integration).
4. New dependencies, if any, with version and release date (must be at least 14 days old).
5. Risks or open questions.

Wait for approval. If the plan touches more than one package or ~10 files, propose splitting it.

## 3. Implement

- Tests first for engine and validation logic, then the code that makes them pass.
- Follow the hard rules in `CLAUDE.md` exactly; never work around them silently.
- If you are unsure of a library API, read its type definitions in `node_modules` first.
- Keep commits focused; do not refactor unrelated code.

## 4. Verify

- Run `bun run lint`, `bun run typecheck`, `bun run test`.
- For PDF output, write the file to `out/` and tell the user exactly what to check
  (open in Chrome, Acrobat and the OS viewer; select and copy text; check scripts).
- Report honestly: what passed, what you could not verify yourself.

## 5. Finish

- Propose a Conventional Commit message (`feat(engine): ...`). Do not push.
- Say which build-plan item ID in `docs/design/build-plan.md` this completes.
- If the work revealed a rule worth keeping, propose a one-line addition to `CLAUDE.md`
  or a skill, or an ADR via `/adr`.
