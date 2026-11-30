# Status

Updated by `/handoff` at the end of every session; loaded automatically at the start of the next one.
Keep it under 40 lines.

- **Last item worked on:** 0.2 Decision records
- **State:** done; ADRs accepted and committed (`bb92aec`) on `docs/0.2-decision-records`; not pushed, no
  pull request yet
- **Next item:** 0.3 Model v2 types (types, JSON Schema, canonical serializer, content hash, linter skeleton)
- **Open problems:** Compose file never run (Compose plugin missing, no Docker daemon access); live design
  doc still needs the object storage note; preview equals PDF byte for byte only if browser and server get the
  same prepared images (`adr/0005-deterministic-output.md:19`), no requirement for that yet
- **Decisions made this session:** ADR 0002 model v2; ADR 0003 engine first; ADR 0004 no browser in
  production (a Chromium service needs a new ADR; interim WeasyPrint left to spike N0); ADR 0005
  deterministic output, starting from prepared resources
- **Notes for next session:** merge 0.2 before branching for 0.3; the 0.3 prompt is in `docs/steps.md`; an
  item counts as done when a commit subject ends in `(ID)`; the root `generate` script is added when
  `scripts/generate.ts` exists; local Bun is 1.4.5, repo pins 1.4.4
