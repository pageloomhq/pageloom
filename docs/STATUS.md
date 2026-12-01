# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 0.10 Core contracts in code
- **State:** in progress. On `feat/0.10-core-contracts` (`a9d7d98`, `c703175`, `91a758f`, `f0b56ec`, the last not
  reviewed); local checks, golden and canvas pass. Remaining: push, PR, CI, merge. Unrecorded:
  0.9 AGPL decision (merged, PR #11), 0.8 `out/layout.pdf` check, 0.7 native Hindi and Arabic readers, 0.6 review
- **Next item:** 0.11 End-to-end slice through every contract, the Phase 0 gate (after 0.10 is merged)
- **Open problems:**
  - Contracts are unused until 0.11; conventions are only written down: field and page-number runs replaced
    before plugins, text resources requested, repeat rows, box origins, `@group` (`docs/design/contracts.md`)
  - 0.11 moves the PDF writer and canvas to the display list; glyph positions become 32-bit, so golden snapshots
    may change and need the user's approval (`adr/0012-core-contracts.md`)
  - Display list: no balance or resource-list checks; decoder memory grows with input, outside input needs a size
    limit (`packages/display-list/src/binary.ts:259`). Existing engine and PDF errors have no catalog codes
  - `.claude/settings.json` allows `bun run golden:*`, covering `golden:approve`: user to deny it and
    `bun run scripts/golden-approve.ts`
  - Canvas check limit 1 pixel above same-page noise (`scripts/canvas-check.ts:23`); misses sub-point shifts and
    slight colour errors on thin text (`adr/0011-golden-and-canvas.md`)
  - Layout: text reshaped per word and line, over budget at 25 rows (`engine/src/text/paragraph.ts:37`; shape once
    in 1.2); breaks at spaces only, bidi per line, 32 levels (`layout/taffy.ts:28`); one `taffy-layout` maintainer
  - Shaping: three-script tables (`engine/src/text/script.ts:8`); rejects RTL above U+FFFF (`bidi.ts:12`) and RTL
    marks needing a second font (`itemize.ts:77`); `shapeLine` is temporary (1.2)
  - PDF: Poppler copies Arabic and one Hindi word badly, cause unknown (1.8); no embedding permission check,
    static TrueType only (`adr/0009-pdf-writer.md`); browser byte identity (`scripts/serve-spike.ts`) not in CI
  - pdfme: no real export tried; v2 lacks vertical alignment, auto font size, corner radius (ADR 0008); slow-CI
    test `convert.test.ts:46`; import (3.10) needs a size limit
  - Commands: check only added values, walk the whole template (`core/src/commands/locate.ts:21`), no delete
  - Linter misses cycles via style pattern fills (`core/src/lint/index-template.ts:63`), reports undefined table
    presets (`lint/rules/references.ts:5`); engine must skip `component_cycle` and `expanded_*` components, PDF
    and HTML must enforce the link list (`lint/rules/links.ts:4`)
  - `dataSchema`, chart `props` free until 2.9 (`core/src/model/types/document.ts:81`); design doc needs model v2
    changes and storage note; no prepared-image parity rule; Compose never run; MCP lacks `~/.bun/bin` on `PATH`
- **Decisions made this session:** ADR 0012 (accepted): display list with binary form v1; engine contracts for
  layout, pagination, plugins, resources and text. `contracts.md` and the plugin-authoring skill updated
- **Notes for next session:** 0.11 prompt in `docs/steps.md`, read `contracts.md` section 9; `golden`,
  `check:canvas`; cases in `scripts/golden-cases.ts`; prefix `PATH="$HOME/.bun/bin:$PATH"`; schema changes need
  `scripts/generate-schema.ts` and `patterns.ts` checkers; Bun 1.4.5 local, 1.4.4 pinned
