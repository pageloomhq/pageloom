# Status

Updated by `/handoff` at the end of every session; loaded automatically at the start of the next one.
Keep it under 40 lines.

- **Last item worked on:** 0.5 pdfme to v2 converter
- **State:** code complete, committed on `feat/0.5-pdfme-converter` (`dd68227`, review fixes `3491bbf`);
  lint, typecheck, tests, dependency and size checks passed. Reviewed three times; the last fixes (size
  limits) are tested but not re-reviewed. Remaining: push, pull request, merge. (0.4: PR #6, no review
  recorded)
- **Next item:** 0.6 Spike: streaming deterministic PDF writer (after 0.5 is merged)
- **Open problems:**
  - Converter samples are hand-written from pdfme source (commit `edb3663`); no real designer export
    tried, and visual fidelity is untestable until canvases render (`adr/0008-pdfme-conversion.md`)
  - Timing tests allow 2 s and may fail on slow CI (`packages/core/src/convert/pdfme/convert.test.ts:46`)
  - Embedded files are detected by shape: bare base64 or an unclosed SVG in text reaches the template, and
    memory grows with input size, so the import API (3.10) needs a request size limit
  - Model v2 lacks vertical text alignment, auto font size and shape corner radius; converted canvas tables
    do not continue onto new pages (`adr/0008-pdfme-conversion.md`)
  - Commands check only the values they add (`adr/0007-editor-command-semantics.md`), walk the whole
    template unbenchmarked (`packages/core/src/commands/locate.ts:21`), have no delete, and no text target
    for key-value or continuation rows (`packages/core/src/commands/inline.ts:13`)
  - Linter misses component cycles via style pattern fills (`packages/core/src/lint/index-template.ts:63`)
    and reports table presets unless defined (`packages/core/src/lint/rules/references.ts:5`)
  - Engine must not expand components with `lint.component_cycle` or `lint.expanded_*`; PDF writer and HTML
    output must enforce the link allow list too (`packages/core/src/lint/rules/links.ts:4`)
  - `dataSchema` and chart `props` are free JSON until 2.9 (`packages/core/src/model/types/document.ts:81`);
    live design doc needs the model v2 changes (ADR 0006, rotation in 0008) and the object storage note
  - No requirement yet that browser and server get the same prepared images (`adr/0005-deterministic-output.md:19`)
  - Compose file never run (no Docker access); `pageloom-dev` MCP fails: `~/.bun/bin` not on its `PATH`
- **Decisions made this session:** ADR 0008 pdfme conversion (canvas per page with zero margins, embedded
  files returned as assets, caller supplies an existing base PDF's asset ID and page sizes, losses are
  `convert.*` warnings with no model change, bounded output, embedded-file detection). v2 rotation is
  degrees clockwise about the box centre. No new dependencies
- **Notes for next session:** the 0.6 prompt is in `docs/steps.md`; prefix shell commands with
  `PATH="$HOME/.bun/bin:$PATH"` until `PATH` is fixed; after changing the schema run
  `bun run scripts/generate-schema.ts`; every new schema pattern needs a checker in `patterns.ts`;
  permission rules block listing `node_modules`; local Bun is 1.4.5, repo pins 1.4.4; the root `generate`
  script is added when `scripts/generate.ts` exists
