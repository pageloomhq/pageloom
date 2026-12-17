# System architecture

One Bun monorepo. The engine package is the centre: the same code runs in a Web Worker in the editor and in the server workers. No browser engine runs in production.

```
apps/      web (React: dashboard, editors; engine in a Web Worker)
           api (temenos on Elysia and Bun: auth, templates, billing, public API)
           worker (Bun worker pool: templates and HTML to PDF)
           docs (developer docs site)
packages/  core      model, data, rules (types, builder, commands, expressions, validation, LaTeX model)
           display-list  renderer-neutral drawing commands (consumed by PDF writer, canvas, SVG, tests)
           engine    layout, text, pages (resolver, text subsystem, Taffy layout, paginator, canvas backend)
           pdf       PDF writer and parser (serializes the display list; never computes layout)
           html      HTML and CSS to v2 blocks
           print     HTML to PDF package: options, header/footer HTML, print CSS → engine; published standalone
           print-images      WebAssembly image decoders (add-on for print)
           print-fonts-noto  Noto fallback fonts by script (add-on for print)
           plugins   block types
           designer  editors drawn on canvas
           ui        shadcn components
           sdk       typed API client
           app-kit   shared blocks for apps built on the studio
           db        Drizzle schema
           email     email templates
           testing   fixtures, golden helpers
infra      PostgreSQL, Redis (BullMQ queue), S3-compatible storage
```

Flow: web → api; api → PostgreSQL (data) and queue (jobs); worker pulls jobs, renders, writes PDFs to storage.

## Dependency rules

- `core` and `display-list` are leaves; `pdf` depends only on `display-list`; `engine` depends on `core`, `display-list` and `pdf`; `plugins` and `html` depend on the engine's plugin API; then `designer` → `web`. Full table: `contracts.md`. The engine never imports plugin implementations.
- `print` depends on `core`, `display-list`, `pdf`, `engine` and `html`; nothing depends on it except `apps/api` and `apps/worker` later.
- Only `api` and `worker` import `db`.
- `core`, `display-list`, `pdf`, `engine`, `html` and the non-panel parts of `plugins` are portable: no React, no `node:*`, no `bun:*`. So is `print`, except `src/cli.ts`.

## Technology stack

| Area | Choice |
|---|---|
| Runtime and tooling | Bun, TypeScript strict, Turborepo, Biome |
| Backend | temenos on Elysia (adr/0133; `apps/api` and `apps/worker` only): Eden Treaty, TypeBox, OpenAPI, Better Auth (organizations, two-factor, admin), API keys, Drizzle on PostgreSQL, BullMQ on Redis, S3-compatible storage, each through its `@temenosjs/*` plugin |
| Engine | HarfBuzz (WebAssembly) shaping and subsetting, Taffy (WebAssembly) layout, bidi-js, own line breaking (UAX #14, adr/0019), hyphen, fflate, bwip-js, jsep, re2js; own PDF writer and parser |
| HTML | parse5 and css-tree feeding the shared engine |
| Frontend | React, Vite, TanStack Router and Query, Tailwind and shadcn, Zustand and Immer |
| Testing | bun test, fast-check, mupdf and pixelmatch golden tests, Playwright, Storybook with Vitest browser mode, Testcontainers, veraPDF in CI |
| Services | Resend, Stripe plus regional providers, OpenTelemetry and Sentry |

Exact versions pinned; only releases at least two weeks old are adopted, except the owner's own `temenos` and `@temenosjs/*` packages (adr/0133).

Object storage is used through the S3 API. Locally and in CI it is SeaweedFS with its S3 gateway
(`docker/compose.yml`, adr/0136); any S3-compatible service works in production.

## Monorepo setup (Bun workspaces + Turborepo)

One repository, `pageloom`. **Bun workspaces** link the packages (one install, one lock file); **Turborepo**
runs tasks across them in dependency order, in parallel where possible, with caching so unchanged packages
are skipped.

### Root files

```
pageloom/
├── package.json          workspaces, root scripts, packageManager
├── turbo.json            task pipeline
├── tsconfig.base.json    strict settings shared by every package
├── biome.json            lint and format for the whole repo
├── bun.lock              committed
├── docker/compose.yml    PostgreSQL, Redis for development
├── scripts/              generate.ts, check-deps.ts, repro tools
└── .github/workflows/ci.yml
```

```json
// package.json (root)
{
  "name": "pageloom",
  "private": true,
  "packageManager": "bun@1.4.4",
  "workspaces": ["apps/*", "packages/*", "tools/*"],
  "scripts": {
    "dev": "turbo run dev",
    "lint": "biome check .",
    "format": "biome format --write .",
    "typecheck": "turbo run typecheck",
    "test": "turbo run test",
    "build": "turbo run build",
    "bench": "turbo run bench --filter=@pageloom/engine",
    "generate": "bun run scripts/generate.ts",
    "check:deps": "bun run scripts/check-deps.ts"
  },
  "devDependencies": { "turbo": "<pinned>", "@biomejs/biome": "<pinned>", "typescript": "<pinned>" }
}
```

```json
// turbo.json
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "typecheck": { "dependsOn": ["^typecheck"], "outputs": [] },
    "test": { "dependsOn": ["^typecheck"], "outputs": [] },
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**"] },
    "bench": { "dependsOn": ["^build"], "cache": false },
    "dev": { "persistent": true, "cache": false }
  }
}
```

### Every package

- Name `@pageloom/<folder>`, `"type": "module"`, `"private": true` unless published.
- Internal dependencies use the workspace protocol: `"@pageloom/core": "workspace:*"`.
- **Internal packages ship TypeScript source** (no build step in development):
  `"exports": { ".": "./src/index.ts" }`.
- **Published packages** (`sdk`, `engine`, `designer`) also have a `build` script producing `dist/`
  (JavaScript via `bun build`, type declarations via `tsc --emitDeclarationOnly`) and `exports` pointing to
  `dist/` in their publish configuration.
- Each package has `tsconfig.json` extending `../../tsconfig.base.json`, and scripts
  `"typecheck": "tsc --noEmit"` and `"test": "bun test"`.
- Tests sit next to the code (`*.test.ts`); fixtures shared across packages live in `packages/testing`.

```json
// packages/engine/package.json (example)
{
  "name": "@pageloom/engine",
  "type": "module",
  "private": true,
  "exports": { ".": "./src/index.ts" },
  "scripts": { "typecheck": "tsc --noEmit", "test": "bun test", "bench": "bun run bench/run.ts" },
  "dependencies": { "@pageloom/core": "workspace:*", "@pageloom/display-list": "workspace:*", "@pageloom/pdf": "workspace:*" }
}
```

### Dependency rules, enforced

`scripts/check-deps.ts` reads every package's `package.json` and fails CI if a dependency breaks the
direction in `contracts.md` (core and display-list as leaves, pdf only on display-list, engine never on plugin implementations), if any package other than `api` and
`worker` depends on `db`, or if a portable package (`core`, `pdf`, `engine`, `html`, `plugins`) depends on
React or imports `node:*` or `bun:*` (portable: core, display-list, pdf, engine, html, plugins). No extra tool is needed.

### Everyday commands

| Command | Does |
|---|---|
| `bun install` | Installs and links every workspace |
| `bun run dev` | Starts the apps in watch mode |
| `bun run test` | Tests packages affected by changes (Turbo cache for the rest) |
| `bun run test --filter=@pageloom/engine` | Tests one package |
| `bun run typecheck`, `bun run lint` | Type checks and lints the repo |
| `bun add <pkg> --cwd packages/engine` | Adds a dependency to one package (only after approval) |

### CI

GitHub Actions: install with the pinned Bun, restore the Turbo cache (`.turbo`), then lint, `check:deps`,
typecheck, test, golden tests and size budgets. A remote Turbo cache can be added later to share results
between machines.
