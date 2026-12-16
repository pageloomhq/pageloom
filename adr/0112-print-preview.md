# 0112. Print layouts and the `<pageloom-preview>` element

- Status: accepted
- Date: 2026-12-16

## Context

PR.10d: the spec (section 13) asks for a `<pageloom-preview>` web component that shows the same output as
the PDF in the browser, and an online playground built on it. `@pageloom/print` must stay free of the DOM.

## Decision

- `printer.layout(options) → PrintLayout`: the same preparation as `print` (options, data templates, images,
  assembled template) and the engine's `layoutDocument`, without writing a PDF. It returns the display list
  of each page, the fonts and images they use, the warnings and how many `prepend`/`append` files there are.
  Those copied pages are in the PDF only; a layout with them warns `print.not_supported`. `maxPages` is
  checked on the laid-out pages. All plain data, so a layout made in a Web Worker clones to the page.
- The engine exports its canvas backend, `drawCanvasPage` with `CanvasSurface` and `CanvasDrawOptions`, and
  `loadFont`, which were internal. A preview draws the PDF's own display list: no second layout path.
- New package `@pageloom/print-preview` (browser only: DOM and canvas allowed, no `node:*`, no React):
  `drawLayoutPage(surface, layout, index, options)` for any 2D surface, `renderLayoutPage(canvas, …)`,
  `decodeLayoutImages` (`forPreview`, colours not converted, as the canvas check) and
  `definePreviewElement(name?)`, which registers the element. Its `layout` property shows every page; the
  `zoom` attribute scales it (1 is real size at 96 px per inch, drawn at the device pixel ratio); it fires
  `rendered`. Nothing is defined on import, so server bundles can import the package.
- `check:preview` (CI, `check` job) draws prints with the element in Chromium and compares every page with
  mupdf's rendering of the PDF, with the canvas check's limits (ADR 0013).

## Consequences

- Hosts serve `harfbuzz.wasm` for the browser build of the engine, as the canvas check does.
- Every page is drawn on each change; long documents want lazy drawing later.
- The playground (paste HTML, header, footer; see pages and download the PDF) is the next step and is
  built on `printer.layout` in a worker plus this element.
