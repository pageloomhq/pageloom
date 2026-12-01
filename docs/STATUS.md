# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 0.9 Golden harness and canvas versus PDF comparison
- **State:** in progress. On `feat/0.9-golden-harness` (`4eeea11`, `0a9c192`, fixes `2d8d61a`, not re-reviewed);
  local checks pass, snapshots approved by the user. Remaining: push, PR, CI (new steps), merge.
  Unrecorded: 0.8 `out/layout.pdf` check (merged, PR #10), 0.7 native Hindi and Arabic readers, 0.6 review
- **Next item:** 0.10 Core contracts in code (after 0.9 is merged)
- **Open problems:**
  - `.claude/settings.json` allows `bun run golden:*`, covering `golden:approve`: user to deny it and
    `bun run scripts/golden-approve.ts`. mupdf is AGPL (`testing` only); accepting it is the user's call
  - Canvas check limit is 1 pixel above same-page noise (`scripts/canvas-check.ts:23`), may fail on CI; misses
    shifts well under 1 pt and slight colour errors on thin text (`adr/0011-golden-and-canvas.md`)
  - Layout speed: 25 rows of four short texts took 62–214 ms (budget 100 ms a page); text is reshaped per word
    and line (`packages/engine/src/text/paragraph.ts:37`). Shape once in 1.2; stacks without Taffy in 1.5
  - Layout spike: breaks at spaces only, orders bidi per line, no grid or alignment, 32 levels at most
    (`packages/engine/src/layout/taffy.ts:28`); `taffy-layout` has one maintainer
  - Copy text in Poppler: extra spaces in Arabic and one Hindi word, some lines misordered; cause unknown,
    other readers unchecked; 1.8 needs copy text to work
  - Shaping: three-script tables (`packages/engine/src/text/script.ts:8`); rejects RTL above U+FFFF
    (`bidi.ts:12`) and RTL marks needing a second font (`itemize.ts:77`); `shapeLine` is temporary (1.2)
  - PDF writer: no embedding permission check, static TrueType only (`adr/0009-pdf-writer.md`); writer and canvas
    item types move to `display-list` in 0.10. Byte identity in a browser (`scripts/serve-spike.ts`) not in CI
  - pdfme: no real export tried; v2 lacks vertical alignment, auto font size, corner radius
    (`adr/0008-pdfme-conversion.md`); slow-CI test `convert.test.ts:46`; import (3.10) needs a size limit
  - Commands check only added values (`adr/0007-editor-command-semantics.md`), walk the whole template
    (`packages/core/src/commands/locate.ts:21`), lack delete and some text targets (`inline.ts:13`)
  - Linter misses cycles via style pattern fills (`packages/core/src/lint/index-template.ts:63`), reports
    undefined table presets (`lint/rules/references.ts:5`); engine must skip `component_cycle` and `expanded_*`
    components, PDF and HTML must enforce the link list (`lint/rules/links.ts:4`)
  - `dataSchema`, chart `props` free JSON until 2.9 (`packages/core/src/model/types/document.ts:81`); design doc
    needs model v2 changes (ADR 0006, 0008) and storage note; no prepared-image parity rule (ADR 0005);
    Compose never run (no Docker); `pageloom-dev` MCP fails: `~/.bun/bin` not on its `PATH`
- **Decisions made this session:** ADR 0011 (accepted): exact golden snapshots with mupdf; canvas compared at
  4x scaled to 2x in Playwright Chromium. Approved `mupdf` 1.28.6, `pixelmatch` 8.0.0, `playwright-core` 1.65.1
- **Notes for next session:** 0.10 prompt in `docs/steps.md`, read `docs/design/contracts.md`; `golden`,
  `check:canvas`, `browser:install`; cases in `scripts/golden-cases.ts`; prefix `PATH="$HOME/.bun/bin:$PATH"`;
  schema changes need `scripts/generate-schema.ts` and `patterns.ts` checkers; Bun 1.4.5 local, 1.4.4 pinned
