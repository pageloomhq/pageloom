# Session prompts

One build item per session. Start fresh (`/clear`), paste the prompt (or run `/next-step`), review the plan,
let it build, run `/check`, verify yourself, commit. Item IDs match `docs/design/build-plan.md`.

## Phase 0

**0.1 Monorepo**
```text
Use the build-step skill. Read docs/design/architecture.md, especially "Monorepo setup". Scaffold the Bun
workspaces + Turborepo monorepo exactly as described there: root package.json, turbo.json,
tsconfig.base.json, biome.json, docker/compose.yml (Postgres, Redis, MinIO), every app and package with its
package.json (source exports, workspace protocol), tsconfig and src/index.ts, scripts/check-deps.ts,
.gitignore, and CI (lint, check:deps, typecheck, test, size budgets, Turbo cache). Folders only for
apps/web, packages/designer, packages/ui. Pin versions from the design. Plan first.
```

**0.12 Dev tooling (right after 0.1)**
```text
Read docs/dev-acceleration.md. Set up tools/pageloom-mcp (ask me to approve the two pinned dependencies),
register it in .mcp.json, and confirm the subagents in .claude/agents and the SessionStart hook in
.claude/settings.json work. Show that design_section and plan_status answer. Plan first.
```

**0.2 Decision records**
```text
Using adr/0000-template.md, write ADRs (0001, engine language, is already accepted): template model v2; engine first, frontend last; no browser in
production (native HTML renderer); deterministic output. Base them on docs/design/overview.md and engine.md.
```

**0.3 Model v2 types**
```text
Use the build-step and template-format skills. Read docs/design/model.md. In packages/core create the v2
TypeBox types, a published JSON Schema, the canonical serializer, content hash and a linter skeleton, with
fast-check round-trip tests. Plan first.
```

**0.4 Builder and commands**
```text
Use the template-format skill. Read the Modes and Rules parts of docs/design/model.md. Add the stacks-and-rows
template builder and pure editor commands (insertBlock, updateBlock, moveBlock, wrapInStack, setRunMarks,
insertField). Test that an invoice built in code validates. Plan first.
```

**0.5 pdfme converter**
```text
Use the template-format skill. Convert pdfme templates into v2: one section per pdfme page with a canvas body.
Add sample pdfme templates as fixtures; converted output must pass schema and linter. Plan first.
```

**0.6 PDF writer spike**
```text
Use the pdf-engine skill. Read the PDF output and guarantees parts of docs/design/engine.md. In packages/pdf
write a streaming PDF writer (objects, Flate streams, xref) producing a page with text, a rectangle and an
embedded subset font with ToUnicode. Output must be byte-identical across two runs. Plan first.
```

**0.7 Shaping spike**
```text
Use the pdf-engine skill. Shape a mixed English, Hindi and Arabic line with harfbuzzjs and bidi-js with Noto
fallback, drawn with the 0.6 writer, in Bun and in a browser. Write out/scripts.pdf. Plan first.
```

**0.8 Taffy spike**
```text
Use the pdf-engine skill. Get Taffy running as WebAssembly in Bun and the browser; connect its measure
callback to our text engine; lay out a stack and a row with real text into the display list. Report binding
maturity and write an ADR. Plan first.
```

**0.9 Golden harness**
```text
Use the pdf-engine skill. Read docs/design/testing.md. Build the golden harness (mupdf, pixelmatch, approve
command) and the canvas-versus-PDF check with Playwright. Plan first.
```

**0.10 Core contracts**
```text
Use the build-step and pdf-engine skills. Read docs/design/contracts.md. Create packages/display-list and
define in code: the display list commands with a binary encoding, the layout tree, BreakOpportunity,
Fragment, Paginator and Page, the BlockPlugin lifecycle, ResourceProvider, and the error catalog. Update
scripts/check-deps.ts to the package boundaries table. Types and tests only, no features. Plan first.
```

**0.11 End-to-end slice (Phase 0 gate)**
```text
Use the build-step and pdf-engine skills. Build contracts.md section 9: a two-page document with a heading,
a mixed English, Hindi and Arabic paragraph, a data-bound table whose header row repeats on page 2, and a
"Page X of Y" footer, flowing through every contract. Prove byte-identical output in Bun and the browser and
canvas equals PDF. Keep each piece minimal; full rules come in Phases 1 and 2. Plan first.
```

## Phase 1 onwards

For each item in `docs/design/build-plan.md`, use this pattern:

```text
Use the build-step skill and the <topic> skill. Build item <ID>: <deliverable>. Read docs/design/<file>.md,
section <name>. Done means: <check from the build plan>. Plan first.
```
