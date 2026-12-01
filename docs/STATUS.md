# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 0.11 End-to-end slice through every contract (the Phase 0 gate)
- **State:** done. Merged to `main` (PRs #13–#16, `b290a94`); CI passed with golden, canvas and identity checks.
  Review fixes in each part were not reviewed again.
- **Phase 0 gate:** confirmed by the user on 2026-12-01
- **Next item:** 1.1 Font manager, in progress: part A script data and corpus, then B fallback and loading,
  C Noto set, D licence checks and caches
- **Open problems:**
  - Fallback ignores the resolved script when picking among loaded fonts, and line height comes from the whole
    chain (`engine/src/text/itemize.ts`, `text/paragraph.ts`): 1.1 part B
  - Slice (`adr/0013-end-to-end-slice.md`): column `cell` content rejected, engine lacks row data
    (`engine/src/resolve/runs.ts:49`, 2.4); registry needs a type cast (`plugins/src/registry.ts:9`); long tables
    cost quadratic time, no row limit (`plugins/src/table/data.ts:19`, 2.4/2.7); headings not kept with next (2.2)
  - Rejected until built: linked or `last` headers, body page numbers, keep-with-next, orphans, widows, flow rules
    on inner blocks, images, links, gradients, transparency. Taffy not used by the engine until 1.5
  - No per-plugin goldens; canvas check takes 2 minutes and misses sub-point shifts (`scripts/canvas-check.ts:30`)
  - Display list: no balance check on tags or resource lists; decoder memory grows with input, outside input needs a
    size limit (`display-list/src/binary.ts:259`). `TextError`, `LayoutError`, `PdfError` lack catalog codes
  - `.claude/settings.json:10` allows `bun run golden:*`, covering `golden:approve`: user to deny it and
    `bun run scripts/golden-approve.ts`
  - Text: reshaped per word and line, over budget at 25 rows (`engine/src/text/paragraph.ts:37`, shape once in 1.2);
    breaks at spaces only, bidi per line; three-script tables (`text/script.ts:8`); rejects RTL above U+FFFF
    (`bidi.ts:12`) and RTL marks needing a second font (`itemize.ts:77`); `shapeLine` is temporary
  - PDF (`adr/0009-pdf-writer.md`): Poppler copies some Arabic and Hindi badly (1.8); no permission check; TrueType only
  - pdfme: no real export tried; v2 lacks vertical alignment, auto font size, corner radius (ADR 0008); slow-CI
    test `convert.test.ts:46`; import (3.10) needs a size limit
  - Commands: check only added values, walk the whole template (`core/src/commands/locate.ts:21`), no delete. Linter
    misses cycles via style pattern fills (`core/src/lint/index-template.ts:63`), reports undefined table presets
    (`lint/rules/references.ts:5`); engine must skip `component_cycle` and `expanded_*` components, PDF and
    HTML must enforce the link list (`lint/rules/links.ts:4`)
  - `dataSchema`, chart `props` free until 2.9; design doc needs model v2 changes and storage note; no
    prepared-image parity rule; Compose never run; pageloom-dev MCP fails to start, `bun` not on its `PATH`
- **Decisions made this session:** ADR 0013 (accepted): engine validates inner blocks, even pages follow the
  document, a box may move to a roomier next page, too-wide words are errors, canvas check at 6 pixels per point
- **Notes for next session:** `generate <template> <data> <out.pdf> [--json --trace --png]`; `check:identity`;
  slice in `tests/golden/slice`; the user runs `golden:approve` and pushes if denied; agent cannot read `out/`;
  prefix `PATH="$HOME/.bun/bin:$PATH"`; Bun 1.4.5 local, 1.4.4 pinned
