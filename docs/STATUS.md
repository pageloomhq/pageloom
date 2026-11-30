# Status

Updated by `/handoff` at the end of every session; loaded automatically at the start of the next one.
Keep it under 40 lines.

- **Last item worked on:** 0.12 Dev tooling (branch `feat/0.12-dev-tooling`, on top of
  `chore/0.1-followup`, pull request #2)
- **State:** committed, checks pass, subagents run; `/mcp` not yet confirmed after a restart
- **Next item:** finish 0.12, then 0.2 Decision records
- **Open problems:** Compose file never run (Compose plugin missing, no Docker daemon access); live design
  doc still needs the object storage note
- **Decisions made this session:** TypeScript 6.0.3; size budgets are provisional; `@pageloom/testing`
  allowed as a devDependency anywhere; local object storage server chosen in Phase 3; Biome skips
  Markdown; MCP SDK 1.32.2 and zod 4.6.7; `bunfig.toml` enforces the 14-day release age
- **Notes for next session:** an item counts as done when a commit subject ends in `(ID)`; the root
  `generate` script is added when `scripts/generate.ts` exists; local Bun is 1.4.5, repo pins 1.4.4
