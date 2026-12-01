# Faster development with fewer tokens

Four tools keep Claude Code fast and its sessions small. Exact syntax for MCP servers, subagents, hooks and
skills can change between Claude Code versions; check the Claude Code docs
(https://docs.claude.com/en/docs/claude-code/overview) if something does not load.

| Tool | Saves tokens by | Lives in |
|---|---|---|
| Session handoff | Starting each session from a 40-line status instead of re-exploring | `docs/STATUS.md`, `/handoff`, `/resume`, SessionStart hook |
| Pageloom dev MCP server | Returning short, structured answers instead of whole files and logs | `tools/pageloom-mcp`, `.mcp.json` |
| Subagents | Doing exploration, test runs, reviews and design lookups in their own context and returning summaries | `.claude/agents/` |
| Lean skills | Short always-loaded descriptions; details only when a skill is used | `.claude/skills/` |

## 1. Session handoff (works from day one)

- **End every session with `/handoff`.** Claude rewrites `docs/STATUS.md`: last item and its state, next item,
  open problems, decisions, notes. Commit it with your work.
- **Start of the next session:** a SessionStart hook in `.claude/settings.json` prints `docs/STATUS.md` into
  the session automatically. Then type `/resume`: Claude summarises where you are in three lines and plans
  the next item without reading anything else until you approve.
- Keep `STATUS.md` under 40 lines; history belongs in Git and ADRs, not there.

## 2. Pageloom dev MCP server

A small development-only MCP server (stdio, run by Bun) in `tools/pageloom-mcp`, registered for the project in
`.mcp.json`. It gives Claude tools whose answers are capped and summarised:

| Tool | Returns | Works from |
|---|---|---|
| `design_section(file, heading?)` | One section of a design file, or its heading list | Day one |
| `plan_status()` | STATUS.md, recent commits, next build-plan item and its check | Day one |
| `check(pkg?)` | ✓/✗ per step (lint, deps, typecheck, test) and only failing output | After 0.1 |
| `render(template, data, png?)` | Page count, total time, output hash, file paths (stage timings and warnings with 1.13) | After 0.6 (needs `generate --json`) |
| `golden(filter?)` | Failing cases with pixel differences and diff image paths | After 0.9 (needs `golden --json`) |
| `pagination_trace(template, data)` | Every page-break decision | After 2.2 (needs `generate --trace`) |
| `bench(case?)` | Compact table versus the baseline, budget breaches flagged | After 1.13 (needs `bench --summary`) |
| `error_code(code)` | The error catalog entry | After 0.10 |

**Set it up (item 0.12, right after 0.1):**

1. Approve two development dependencies for `tools/pageloom-mcp`: `@modelcontextprotocol/sdk` and `zod`,
   pinned to exact versions at least 14 days old (`bun add <pkg>@<version> --cwd tools/pageloom-mcp`).
2. Add `tools/*` to the root workspaces (or keep it standalone), then run `bun install`.
3. `.mcp.json` at the repository root registers the server; restart Claude Code and approve the project
   server when asked. Check it is connected with the `/mcp` command inside Claude Code.
4. Ask: "Use the pageloom-dev design_section tool to show the headings of pagination." You should get only the
   heading list.
5. As later items add `--json`, `--trace` and `--summary` flags to the scripts, the remaining tools start
   working; each build item that adds a script also updates its tool.

**Rules for tools:** answers under 6,000 characters; paths instead of file contents; failures instead of full
logs; never return customer data or secrets; read-only except writing into `out/`.

## 3. Subagents

Defined in `.claude/agents/`, each with a narrow job, limited tools and a word limit on its answer:

| Subagent | Use it to | Model |
|---|---|---|
| `explorer` | Find where something is implemented or what a change touches | Haiku (fast, cheap) |
| `test-runner` | Run checks and tests and report only failures | Haiku |
| `reviewer` | Review the diff against CLAUDE.md, contracts and skills before committing | Sonnet |
| `design-lookup` | Find the exact design rule for a question | Haiku |

Ask for them by name, for example: "Use the explorer subagent to find where table header rows are
repeated," or "Run the test-runner subagent for @pageloom/engine." Their reading happens in their own context;
only the summary comes back.

## 4. Lean skills

- Skill descriptions are always in context, so each is one short sentence of triggers.
- Skill bodies load only when used; long details live in `docs/design/` and `docs/specs/`, which skills point to
  by section rather than copying.
- When adding a skill: description under about 150 characters, body under about 120 lines, details by reference.

## Habits that keep sessions small

- One build item per session; `/handoff` at the end; `/clear` instead of continuing an old session.
- Ask for design rules through `design_section` or `design-lookup`, never "read the design".
- Run tests through `check` or `test-runner`, never long raw commands in the main session.
- Point at exact files (`@packages/engine/src/paginate/table.ts`).
- Use a smaller model for routine edits; a stronger one for engine design (`/model`).
