# Status

Updated by `/handoff` at the end of every session; loaded automatically at the start of the next one.
Keep it under 40 lines.

- **Last item worked on:** 0.6 Spike: streaming deterministic PDF writer
- **State:** in progress. Code committed on `feat/0.6-pdf-writer` (`0739e07`); lint, typecheck, tests,
  dependency and size checks passed, and two processes write identical bytes. Remaining: open
  `out/spike.pdf` in Chrome, Acrobat and the OS viewer and copy its text; review (not done); commit this
  file; push, pull request, merge. (0.5 merged, PR #7. 0.4: PR #6, no review recorded)
- **Next item:** 0.7 Spike: HarfBuzz English, Hindi, Arabic in Bun and browser (after 0.6 is merged)
- **Open problems:**
  - PDF writer: Poppler adds a space after an offset mark in `/ActualText` (`packages/pdf/src/content.ts:119`;
    check Hindi and Arabic in real readers); no browser byte test, CI parser (0.9) or embedding permission
    check; static TrueType only; input types move to `display-list` in 0.10 (`adr/0009-pdf-writer.md`)
  - pdfme converter: samples hand-written, no real export tried, last size-limit fixes not re-reviewed;
    model v2 lacks vertical text alignment, auto font size and corner radius; converted canvas tables do not
    continue (`adr/0008-pdfme-conversion.md`). Timing tests may fail on slow CI
    (`packages/core/src/convert/pdfme/convert.test.ts:46`). Bare base64 or unclosed SVG gets through and
    memory grows with input, so the import API (3.10) needs a request size limit
  - Commands check only added values (`adr/0007-editor-command-semantics.md`), walk the whole template
    unbenchmarked (`packages/core/src/commands/locate.ts:21`), have no delete, and no text target for
    key-value or continuation rows (`packages/core/src/commands/inline.ts:13`)
  - Linter misses cycles via style pattern fills (`packages/core/src/lint/index-template.ts:63`) and reports
    undefined table presets (`packages/core/src/lint/rules/references.ts:5`); engine must skip `component_cycle`
    and `expanded_*` components, PDF and HTML must enforce the link list (`packages/core/src/lint/rules/links.ts:4`)
  - `dataSchema` and chart `props` are free JSON until 2.9 (`packages/core/src/model/types/document.ts:81`);
    live design doc needs the model v2 changes (ADR 0006, rotation in 0008) and the object storage note
  - No rule yet that browser and server get the same prepared images (`adr/0005-deterministic-output.md:19`);
    Compose file never run (no Docker access); `pageloom-dev` MCP fails: `~/.bun/bin` not on its `PATH`
- **Decisions made this session:** ADR 0009 PDF writer (pages streamed, shared objects last; file ID from
  chunk hashes; HarfBuzz subsetter with glyph IDs retained, WebAssembly bytes passed in; ToUnicode plus
  `/ActualText`; static TrueType only). Approved dependencies `fflate` 0.8.3 and `harfbuzzjs` 1.6.4 (also a
  root dev dependency). Noto Sans Regular v2.015 and its OFL licence committed to `assets/fonts/`
- **Notes for next session:** 0.7 prompt is in `docs/steps.md`; needs Devanagari and Arabic Noto fonts and
  approval for `bidi-js`; `bun run scripts/spike-pdf.ts` writes the 0.6 sample; a cluster's text goes on its
  first drawn glyph, also in RTL; prefix commands with `PATH="$HOME/.bun/bin:$PATH"`; after schema changes
  run `scripts/generate-schema.ts` and add `patterns.ts` checkers; listing `node_modules` is blocked; local
  Bun 1.4.5, repo pins 1.4.4; add root `generate` script with `scripts/generate.ts`
