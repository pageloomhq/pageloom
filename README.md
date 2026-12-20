# Pageloom · Claude Code kit (v2)

Everything needed to build Pageloom with Claude Code: the v2 design split into small topic files,
a short CLAUDE.md, project skills, slash commands and setup guides.

## What's inside

```
pageloom-claude-kit/
├── CLAUDE.md                       short project memory (loaded every session)
├── .claude/
│   ├── settings.json               safe commands allowed; heavy folders blocked from reading
│   ├── commands/                   /next-step, /check, /adr, /golden-review, /debug, /postmortem, /new-block, /bench,
│   │                               /handoff, /resume
│   ├── agents/                     explorer, test-runner, reviewer, design-lookup
│   └── skills/                     build-step, template-format, pdf-engine, data-validation,
│                                   math-chem, images-assets, html-renderer, api-backend,
│                                   debugging-ops, plugin-authoring, performance,
│                                   rich-text-editor
├── docs/
│   ├── design/                     v2 design by topic: README.md (index), overview, architecture, model,
│   │                               data, engine, pagination, editor, fonts, math, images, html,
│   │                               backend, ai, testing, build-plan
│   ├── steps.md                    session prompts for Phase 0 and the pattern for later items
│   ├── specs/                      detailed specs: rich text editor, math and chemistry, images, HTML to PDF
│   ├── feature-backlog.md          ideas only, not yet in the design
│   ├── prototypes/                 formula editor and rich text editor prototypes
│   ├── how-to-use-claude.md        step-by-step playbook: daily rhythm, prompts for every situation
│   ├── dev-acceleration.md         dev MCP server, subagents, session handoff, lean skills
│   ├── STATUS.md                   session handoff file (updated by /handoff)
│   ├── claude-code-guide.md        working with Claude Code, including saving tokens
│   └── setup-ubuntu.md             complete Ubuntu + Claude Code desktop setup
├── .mcp.json                       registers the pageloom-dev MCP server for this project
├── tools/pageloom-mcp/             development-only MCP server (Bun, stdio)
├── adr/
├── assets/fonts/README.md
└── tests/golden/invoice/data.json  sample payload
```

## How to use it

1. On Ubuntu, follow `docs/setup-ubuntu.md`. Elsewhere, install Git, Docker, Bun 1.5.0 and Claude Code.
2. Copy everything (including hidden `.claude/`) into your project:
   ```bash
   mkdir -p ~/Projects/pageloom && cp -R pageloom-claude-kit/. ~/Projects/pageloom/
   ```
3. The fonts are included (`assets/fonts/README.md`).
4. Open the project in Claude Code and run `/next-step` (starts with item 0.1).
5. Read `docs/how-to-use-claude.md` for the daily rhythm and ready-made prompts.

## Keeping it in sync

The live design (https://claude.ai/artifact/QoJvgLQuR1yFTvstfC8xFk) and `docs/design/` must agree.
When a decision changes: update the live doc, update the matching `docs/design/` file, adjust CLAUDE.md
or a skill if a rule changed, and record it in `adr/`.
# pageloom

## Licence

The print packages are dual licensed under the GNU AGPL v3.0 ([LICENSE](LICENSE)) or a commercial licence
([COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)).
