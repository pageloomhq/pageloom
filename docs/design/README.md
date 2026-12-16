# Pageloom design v2 · index

Source of truth for building Pageloom. Live, editable version (with diagrams):
https://claude.ai/artifact/QoJvgLQuR1yFTvstfC8xFk

**Read only the file a task needs.** Each file is self-contained.

| File | Covers |
|---|---|
| `overview.md` | Product, top features, users, principles, document and design modes |
| `architecture.md` | Apps, packages, infrastructure, dependency rules, technology stack, monorepo setup (Bun workspaces + Turborepo) |
| `contracts.md` | **Core contracts:** package boundaries, layout tree, fragments and paginator, display list, plugin lifecycle, resource provider, validation stages and error catalog, determinism, Phase 0 proof |
| `model.md` | Template model v2 (sections, blocks, runs), additional elements, template JSON quality and linter |
| `data.md` | Data shapes, binding, expressions, data schema, validation, form-fill pages |
| `engine.md` | Engine pipeline, WebAssembly use, text, PDF output, the 19 components, public API, the 5 guarantees, speed risks and fixes |
| `pagination.md` | Flow, headers and footers, tables across pages, keep rules, anchors, page formats and margins |
| `print-production.md` | Bleed, crop marks and CMYK output (PR.14) |
| `footnotes.md` | Footnotes: the run, HTML `float: footnote`, numbering, placement at the page foot, tagging (PR.13a) |
| `editor.md` | Document and design modes, rich text (Google Docs level), formula editor, browser performance budgets |
| `tables-lists.md` | Table model and editing (merges, resizing, header rows repeated by default), tables across pages, nested lists |
| `fonts.md` | Font sources, behaviour in PDFs, browser loading, fonts in JSON |
| `math.md` | Formulas: placement, LaTeX subset, chemistry, layout, pagination, editing, milestones |
| `images.md` | Images and assets: sources, cleaning, safe fetching, embedding, export |
| `html.md` | Native HTML to PDF (no browser), HTML templates, HTML import |
| `backend.md` | API, conventions, generation flow, storage, security, audit, business model, editions, self-hosting |
| `ai.md` | AI template assistant: tools, scope, cost |
| `testing.md` | Test levels, global readiness, working practices |
| `extensions.md` | Feature taxonomy (block plugins, object tools, editor tools, document tools), extension points, future features and their phases |
| `debugging.md` | Repro bundles, observability, engine inspection, rollback, incident process |
| `build-plan.md` | Definition of done, numbered items for Phases 0 to 7, gates, risks, open decisions |
| `print-first-track.md` | Current track: build order and rules for shipping `@pageloom/print` before the studio |
| `opentempl-learnings.md` | Ideas adopted from OpenTempl (OT.1 to OT.6), what is not adopted, reuse rule |
| `../specs/mcp-server.md` | MCP server: tools, drafts, previews, open-in-studio link (OT.1) |
| `../specs/design-check.md` | Design check rules, panel and markers (OT.2, 4.15) |
| `../specs/templates-as-code.md` | Styles × layouts, helper kit, validating build (OT.3, 4.16) |
| `../specs/print-package.md` | `@pageloom/print`: features, options, header and footer HTML, print CSS, security, releases |

Detailed component specs (older, more detail, v2 files win on conflict): `docs/specs/`.
