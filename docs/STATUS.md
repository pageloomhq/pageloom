# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 0.7 Spike: HarfBuzz English, Hindi, Arabic in Bun and browser
- **State:** in progress. Committed on `feat/0.7-shaping-spike` (`07fa36f`, fixes `372eb08`); lint, typecheck,
  tests, dependency and size checks passed; Bun and headless Chromium 157 wrote identical bytes. Remaining:
  native Hindi and Arabic readers confirm `out/scripts.pdf` (the item's check); open it in Chrome, Acrobat and
  the OS viewer and copy its text; browser check in a normal browser; review of the fixes (not done); commit
  this file; push, pull request, merge. (0.6 merged, PR #8; no review or reader check recorded)
- **Next item:** 0.8 Spike: Taffy WebAssembly measuring text via our engine (after 0.7 is merged)
- **Open problems:**
  - Copy text in Poppler: extra spaces in Arabic words and one Hindi word, some Arabic and mixed lines
    misordered; cause unknown, other readers unchecked; 1.8 needs copy text to work
  - 3 of 4 headless `--dump-dom` runs after the fixes showed "working…" (likely early capture, unconfirmed);
    browser check (`scripts/serve-spike.ts`) not in CI; Firefox untested; harfbuzzjs bundles need `module`
    external and `harfbuzz.wasm` beside them
  - Shaping: three-script tables (`packages/engine/src/text/script.ts:8`); rejects RTL above U+FFFF
    (`bidi.ts:12`) and RTL marks needing a second font (`itemize.ts:77`); `shapeLine` is temporary (1.2)
  - PDF writer: no CI parser (0.9) or embedding check; static TrueType only (`adr/0009-pdf-writer.md`, 0.10)
  - pdfme converter: no real export tried, size-limit fixes not re-reviewed; v2 lacks vertical text alignment,
    auto font size, corner radius; converted canvas tables do not continue (`adr/0008-pdfme-conversion.md`);
    slow CI may fail timing tests (`packages/core/src/convert/pdfme/convert.test.ts:46`); import API (3.10)
    needs a request size limit (bare base64 and unclosed SVG pass)
  - Commands check only added values (`adr/0007-editor-command-semantics.md`), walk the whole template
    (`packages/core/src/commands/locate.ts:21`), lack delete and some text targets (`inline.ts:13`)
  - Linter misses cycles via style pattern fills (`packages/core/src/lint/index-template.ts:63`), reports
    undefined table presets (`lint/rules/references.ts:5`); engine must skip `component_cycle` and `expanded_*`
    components, PDF and HTML must enforce the link list (`lint/rules/links.ts:4`)
  - `dataSchema`, chart `props` free JSON until 2.9 (`packages/core/src/model/types/document.ts:81`); design doc
    needs model v2 changes (ADR 0006, 0008) and storage note; no prepared-image parity rule (ADR 0005)
  - Compose never run (no Docker); `pageloom-dev` MCP fails: `~/.bun/bin` not on its `PATH`
- **Decisions made this session:** no new ADR; ADR 0009 amended (invisible characters never enter a glyph's
  shared ToUnicode entry; 0.7 results). Approved `bidi-js` 1.1.0, `harfbuzzjs` 1.6.4 in engine; engine tests
  use `fast-check` 4.10.2. Noto Sans Devanagari v2.007 and Arabic v2.013 committed
- **Notes for next session:** 0.8 prompt is in `docs/steps.md` (needs an ADR and approval for Taffy);
  `scripts/spike-scripts.ts` writes the 0.7 sample; prefix commands with `PATH="$HOME/.bun/bin:$PATH"`; after
  schema changes run `scripts/generate-schema.ts` and add `patterns.ts` checkers; settings deny reading
  `node_modules` and `out/`; local Bun 1.4.5, repo pins 1.4.4; add root `generate` script
