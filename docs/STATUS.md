# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 0.8 Spike: Taffy WebAssembly measuring text via our engine
- **State:** in progress. Committed on `feat/0.8-taffy-spike` (`02883bb`, fixes `d1598d6`, not re-reviewed);
  checks passed; Bun and headless Chromium bytes identical. Remaining: check `out/layout.pdf`;
  push, pull request, merge. 0.7 merged (PR #9), but native Hindi and Arabic readers (its
  check), PDF readers and a normal browser are unrecorded; so is any 0.6 review or reader check
- **Next item:** 0.9 Golden harness and canvas versus PDF comparison (after 0.8 is merged)
- **Open problems:**
  - Layout speed: 25 rows of four short texts took 62–214 ms against a 100 ms page budget; each word and growing
    line is reshaped (`packages/engine/src/text/paragraph.ts:37`). Shape once in 1.2; stacks without Taffy in 1.5
  - Layout spike: breaks at spaces only, orders bidi per line, no grid or alignment, 32 levels at most
    (`packages/engine/src/layout/taffy.ts:28`); `taffy-layout` has one maintainer
  - Copy text in Poppler: extra spaces in Arabic and one Hindi word, some lines misordered; cause unknown,
    other readers unchecked; 1.8 needs copy text to work
  - Browser check (`scripts/serve-spike.ts`) not in CI, Firefox untested; headless `--dump-dom` captures too early
    unless the load event is delayed; bundles need `module` external and `harfbuzz.wasm` beside them
  - Shaping: three-script tables (`packages/engine/src/text/script.ts:8`); rejects RTL above U+FFFF
    (`bidi.ts:12`) and RTL marks needing a second font (`itemize.ts:77`); `shapeLine` is temporary (1.2)
  - PDF writer: no CI parser (0.9) or embedding check; static TrueType only (`adr/0009-pdf-writer.md`, 0.10)
  - pdfme converter: no real export tried; v2 lacks vertical alignment, auto font size, corner radius
    (`adr/0008-pdfme-conversion.md`); slow-CI test `convert.test.ts:46`; import (3.10) needs a size limit
  - Commands check only added values (`adr/0007-editor-command-semantics.md`), walk the whole template
    (`packages/core/src/commands/locate.ts:21`), lack delete and some text targets (`inline.ts:13`)
  - Linter misses cycles via style pattern fills (`packages/core/src/lint/index-template.ts:63`), reports
    undefined table presets (`lint/rules/references.ts:5`); engine must skip `component_cycle` and `expanded_*`
    components, PDF and HTML must enforce the link list (`lint/rules/links.ts:4`)
  - `dataSchema`, chart `props` free JSON until 2.9 (`packages/core/src/model/types/document.ts:81`); design doc
    needs model v2 changes (ADR 0006, 0008) and storage note; no prepared-image parity rule (ADR 0005)
  - Compose never run (no Docker); `pageloom-dev` MCP fails: `~/.bun/bin` not on its `PATH`
- **Decisions made this session:** ADR 0010 (accepted): approved `taffy-layout` 4.0.0 behind one module,
  rounding off, limits on depth, lengths and measure calls
- **Notes for next session:** 0.9 prompt is in `docs/steps.md`; read `docs/design/testing.md`; mupdf, pixelmatch
  and Playwright need approval; samples: `scripts/spike-scripts.ts`, `spike-layout.ts`; `bun run bench` times
  layout; prefix commands with `PATH="$HOME/.bun/bin:$PATH"`; after schema changes run
  `scripts/generate-schema.ts` and add `patterns.ts` checkers; settings deny reading `node_modules`, `dist/`,
  `out/`; local Bun 1.4.5, repo pins 1.4.4; add root `generate` script
