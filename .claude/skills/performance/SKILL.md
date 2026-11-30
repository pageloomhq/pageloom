---
name: performance
description: Anything slow, benchmarks and budgets, profiling, caching, WebAssembly boundaries, editor frame times, /bench.
---

# Performance

Targets and fixes: `docs/design/engine.md` (Performance, Speed risks and fixes) and `docs/design/editor.md`
(Browser performance). Budgets live in `bench/budgets.json` and are enforced in CI.

## Budgets (summary)

Server: typical one-page invoice well under 100 ms warm; flat memory for any page count.
Browser: keystroke to screen < 16 ms; drag 60 fps; page re-render < 50 ms in the worker; studio usable < 2 s
first visit, < 1 s return; 100-page document < 300 MB.

## Rules for hot-path code

- **Measure first.** Never optimize without a benchmark or profile showing the hot spot; report numbers
  before and after.
- **Order of fixes:** algorithm → avoid repeated work (caching, memoization) → fewer allocations →
  only then Rust/WebAssembly for that one module, behind the same interface, with an ADR.
- **Boundary discipline:** no per-word or per-glyph calls into WebAssembly; batch whole paragraphs; pass
  offsets into shared buffers; read results as typed arrays; no strings across the boundary in loops.
- **Layout:** pre-measure min/max widths before Taffy; memoize measurements by width; Taffy only for
  flex and grid; normal flow in our own code.
- **Data structures:** struct-of-arrays typed arrays for glyph runs; binary display list; no object per glyph.
- **Caches** must be keyed by everything that affects output (font, size, text, language, features,
  engine version) and bounded (LRU); a cache must never change output.
- **Template compilation:** static parts are cached per template version and engine version.
- **Streaming:** never hold all pages; write and release each page.
- **Workers:** warm start (fonts parsed, WebAssembly compiled); parallel per-record and section rendering
  merged in deterministic order.
- **Editor:** engine in a Web Worker with OffscreenCanvas; send command patches, return transferable
  bitmaps; never block the main thread; React never draws the canvas.
- **Visual extensions:** unused fields and tools cost nothing (tools lazy-loaded); raster effects (blurred
  shadow, glow, blur) render once into a cached per-block layer, move as a bitmap while dragging, re-render
  only when content, size or effect changes, and are skipped in quick previews; complex paths and SVGs are
  simplified for the current zoom on screen (full detail in PDFs); pattern tiles render once and are reused;
  image adjustments are applied once in preparation and cached by settings; thumbnails render small in idle
  time; clipboard history is bounded.
- **Determinism stays intact:** parallelism and caching must give byte-identical output.

## Benchmarks

- Corpus in `bench/corpus/`: one-page invoice, 500-row invoice, 60-column table, mixed Arabic and Hindi,
  formula-heavy paper, 10,000-record merge, CJK report, HTML report, effects-heavy certificate (blurred
  shadows, glow, gradients, patterns) and vector-heavy design (complex paths and imported SVGs).
- Each run records per-stage timings (resolve, layout, paginate, display list, write), peak memory and
  output hash, and compares with `bench/baseline.json`.
- A regression beyond the budget's tolerance fails CI; intentional changes update the baseline in the
  same commit with a reason.

## Profiling

- Server: run the benchmark under Bun's profiler (CPU profile), open the profile as a flame graph, and look
  for the widest stacks in resolve, layout and shaping.
- Browser: Chrome DevTools Performance panel on the editor with the worker thread selected; check long
  tasks on the main thread (should be none) and worker frame times.
- Memory: heap snapshots before and after rendering a large document; look for retained page data.

## Reporting

Report: what was slow (stage and numbers), root cause, change, before and after numbers on the corpus,
and confirmation that output hashes are unchanged.
