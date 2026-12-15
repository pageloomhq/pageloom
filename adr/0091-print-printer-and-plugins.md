# 0091. The print package's printer, and its use of the built-in plugins

- Status: accepted
- Date: 2026-12-15

## Context

PR.2 prints the body: `@pageloom/print` turns options and HTML into a PDF. Writing a PDF needs the built-in block
plugins (the engine knows blocks only through the registry it is given) and the HarfBuzz subsetter
WebAssembly, whose bytes the engine takes as `subsetter`. The contracts did not let `print` depend on
`plugins`, and the library may not read files, so it cannot load the WebAssembly itself.

## Decision

- `print` may depend on `plugins` (contracts, section 1; `scripts/check-deps.ts`). It passes `builtinPlugins`.
- The library's entry is `createPrinter({ subsetter, fonts })`, which returns `print(options)`. A printer keeps
  its fonts and a font cache between prints. The spec's plain `printHtml(options)` comes with bundling (PR.6),
  where the WebAssembly ships inside the package; the server and CLI entries may read it from disk.
- Page options reach `@pageloom/html` as overrides of the `@page` rules (`HtmlOptions.page`), and extra
  CSS as style sheets after the document's (`HtmlOptions.css`), so precedence is options > `@page` > defaults
  and positioned boxes and margin boxes are placed for the final page.
- Options not built yet: `output.password`, `output.signature`, `output.pdfA` and `page.ranges` fail with
  `print.invalid_options` (a file must not be less safe than asked); the rest are left out with a
  `print.not_supported` warning. Skipped HTML features become `html.unsupported` warnings.
- `limits.maxPages` is checked after layout; `limits.timeoutMs` is not enforced yet.

## Consequences

- A print's own fonts need a family name until PR.5 reads it from the file; the HTML body font is Noto Sans,
  which the caller supplies (later the Noto add-on).
- The engine exports `presetSize`, so HTML places frames on every named page size.
