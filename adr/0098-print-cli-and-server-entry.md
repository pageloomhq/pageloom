# 0098. Print CLI and server entry

- Status: accepted
- Date: 2026-12-15

## Context

PR.6a: the spec's plain `printHtml(options)` and the CLI (`bunx @pageloom/print in.html -o out.pdf ...`)
need the HarfBuzz subsetter and fonts without the caller passing them. ADR 0091 left `printHtml` for PR.6.

## Decision

- `@pageloom/print/server` (Bun and Node) exports `printHtml(options)` and `defaultPrinter()`: one shared
  printer, made on first use, with the subsetter read from the pinned `harfbuzzjs` and the Noto fallbacks
  from `@pageloom/print-fonts-noto/server`. A failed start is retried on the next call.
- `src/cli.ts` (bin `pageloom-print`): one HTML file in, `-o` out (default the input's name with `.pdf`);
  `--options print.json` with flags winning; `--size`, `--landscape`, `--margin` (CSS shorthand),
  `--header`, `--footer`, `--css`, `--font`, `--asset name=file`, `--title`, `--lang`, `-q`. Warnings go
  to stderr. Exit 0 printed, 1 print error (with its code), 2 usage. `runCli(args, io)` takes its file and
  output access as a parameter for tests.
- Contracts: print may depend on `print-fonts-noto`, imported only from `src/server.ts` and `src/cli.ts`;
  check-deps enforces it, so the portable library stays free of the add-on and of `node:*`.

## Consequences

- The CLI never fetches: remote images are left out with a warning until there is an SSRF-safe fetcher to
  pass. `--watch`, `--preview`, `--debug` and `--data` come later.
- `printHtml` is in `./server`, not the portable index, until bundling embeds the wasm and fonts (PR.6b).
