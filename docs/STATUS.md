# Status

Updated by `/handoff` at the end of every session; loaded automatically at the start of the next one.
Keep it under 40 lines.

- **Last item worked on:** 0.1 Monorepo (branch `feat/0.1-monorepo`)
- **State:** done; CI green on the pull request
- **Next item:** 0.12 Dev tooling (see `docs/steps.md`) (pull request #1 for 0.1 is merged)
- **Open problems:** Compose file never run (Compose plugin missing, no Docker daemon access); live design
  doc still needs the object storage note
- **Decisions made this session:** TypeScript 6.0.3; `tools/*` joins workspaces and lint in 0.12; size
  budgets are provisional; `@pageloom/testing` allowed as a devDependency anywhere; local object storage
  server chosen in Phase 3 (S3 API; MinIO images unavailable); Biome skips Markdown
- **Notes for next session:** root `generate` script is added when `scripts/generate.ts` exists
