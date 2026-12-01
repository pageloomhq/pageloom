# Status

Updated by `/handoff` at the end of each session; loaded at the start of the next. Keep it under 40 lines.

- **Last item worked on:** 1.1 Font manager
- **State:** done. Merged to `main` (PRs #18–#25, `abb9e05`); CI passed. Parts: script data and corpus, font choice
  and missing fonts, Noto set with bold, embedding permissions, font cache and a leak fix. Push and merge branch
  `docs/close-1.1` (ADR 0018 acceptance, this file). Review fixes were not reviewed again
- **Next item:** 1.2 Text engine (itemize, bidi, shape, break, hyphenate, align, justify, tab stops, auto-shrink)
- **Open problems:**
  - Corpus: `Hang`, `Hani`, `Hira`, `Kana`, `Zsye` need CFF or variable fonts (1.8); `Phnx`, RTL above U+FFFF (1.2).
    No italics; new scripts checked only for glyphs and by the `scripts` golden page
  - Text (1.2): reshaped per word and line (`engine/src/text/paragraph.ts:42`); lines itemized again for height
    (`:64`); breaks at spaces only (`:40`), so Thai, Lao, Khmer, Myanmar wrap badly; bidi per line; rejects some RTL
    (`text/bidi.ts:12`, `text/itemize.ts:90`); no shaping cache; layout bench over budget
  - Fonts: dropped HarfBuzz objects are collected late, so memory grows with many distinct fonts (ADR 0018, 3.3);
    HarfBuzz keeps every language tag (`text/shape.ts:136`); a wrong provider hash can give an unreadable PDF
  - `paginate/paginator.test.ts:158` takes 16 s and passes its 30 s limit under machine load: may flake on CI
  - Slice (ADR 0013): column `cell` rejected (`engine/src/resolve/runs.ts:50`, 2.4); registry type cast
    (`plugins/src/registry.ts:9`); long tables quadratic, no row limit (`plugins/src/table/data.ts:19`, 2.4/2.7);
    headings not kept with next (2.2)
  - Rejected until built: linked or `last` headers, body page numbers, keep-with-next, orphans, widows, flow rules
    on inner blocks, images, links, gradients, transparency. Taffy unused until 1.5. Render report (1.13): font
    warnings only, which `generatePdf` drops (`render/document.ts:397`, ADR 0015)
  - Canvas check about 3 minutes; misses sub-point shifts (`scripts/canvas-check.ts:31`); no per-plugin goldens
  - Display list: no tag or resource-list balance checks; outside input needs a size limit
    (`display-list/src/binary.ts:259`). `TextError`, `LayoutError`, `PdfError` lack catalog codes. Poppler copies
    some Arabic and Hindi badly, and only TrueType embeds (ADR 0009, 1.8)
  - `.claude/settings.json:10` allows `golden:approve` through `bun run golden:*`: user to deny it and its script
  - pdfme: no real export tried; v2 lacks vertical alignment, auto font size, corner radius (ADR 0008); timing
    limit 6 s (`core/src/convert/pdfme/convert.test.ts:45`); import (3.10) needs a size limit
  - Commands check only added values, no delete; linter misses pattern-fill cycles; engine must skip cyclic and
    `expanded_*` components; PDF and HTML must enforce the link list; `dataSchema` free until 2.9. Design doc needs
    model v2 changes; Compose never run; pageloom-dev MCP fails to start, `bun` not on its `PATH`
- **Decisions made this session:** all accepted: ADR 0014 (font choice, line height), 0015 (missing fonts), 0016
  (no CJK or emoji yet), 0017 (forbidden fonts fail), 0018 (caller-owned font cache, provider may give the hash)
- **Notes for next session:** fonts in `assets/fonts/manifest.json`; corpus in `tests/corpus`; one PR per part; ask
  before downloading; the user approves goldens and pushes; agent cannot read `out/` or snapshots; prefix
  `PATH="$HOME/.bun/bin:$PATH"`; Bun 1.4.5 local, 1.4.4 pinned
