# 0100. Bundling @pageloom/print

- Status: accepted
- Date: 2026-12-15

## Context

PR.6c: the print package must install and run from npm in a clean project, under Node and Bun, before the
0.1 beta (spec, section 17). The workspace packages are TypeScript sources linked by Bun workspaces.

## Decision

- `bun run build:print` writes `dist/print`: the workspace packages (core to print, and the Noto add-on)
  bundled as ESM for Node (`index.js`, `server.js`, `cli.js` with a `node` shebang, shared chunks); third-party
  packages stay external, listed with their pinned versions (the build fails if two packages pin one
  differently); the Noto files, licences and manifest copied to `fonts/`, which `notoFontsFromDisk` finds
  beside the bundle. Version `0.1.0-beta.0`; Node 22 or later.
- `bun run check:print-release` packs the bundle, installs it in a temporary project with npm, prints one
  multi-script document under Node and Bun through `printHtml` and `printHtmlStream`, and runs the CLI. The
  PDFs must match byte for byte across runtimes and between whole and streamed output.
- Fixed for Node: `hyphen` pattern imports name their `.js` files (the package has no exports map), and the
  CLI finds whether it is the main module without `import.meta.main` (Node 22 lacks it).

## Consequences

- Type declarations (added in PR.6d): each bundled package's declarations go under `types/<name>`, with
  `@pageloom/*` imports made relative and relative imports given their `.js` file; `index.d.ts` and
  `server.d.ts` re-export print's. Core's inferred TypeBox schema types cannot be named (TS4023) and are
  written anyway. The release check type-checks a consumer with `nodenext` resolution, including one
  `@ts-expect-error`, so `any` types would fail it.
- No browser or worker bundle with embedded wasm yet.
- The release check needs the npm registry, so it is not in CI; run it before publishing. Publishing to npm
  is a separate, explicit step.
