# Status

Updated by `/handoff` at the end of every session; loaded automatically at the start of the next one.
Keep it under 40 lines.

- **Last item worked on:** 0.1 Monorepo (branch `feat/0.1-monorepo`)
- **State:** committed, local checks pass; done once CI is green (needs push and pull request)
- **Next item:** confirm CI for 0.1, then 0.12 Dev tooling
- **Open problems:** Compose file never run (Compose plugin missing, no Docker daemon access); live design
  doc still needs the object storage note
- **Decisions made this session:** TypeScript 6.0.3; `tools/*` joins workspaces and lint in 0.12; size
  budgets are provisional; `@pageloom/testing` allowed as a devDependency anywhere; local object storage
  server chosen in Phase 3 (S3 API; MinIO images unavailable)
- **Notes for next session:** root `generate` script is added when `scripts/generate.ts` exists
