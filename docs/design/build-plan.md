# Complete build plan

> Current order: print-first track (print-first-track.md). Items 2.6–2.12 and Phases 3–6 resume after the @pageloom/print beta.

Every capability mapped to a phase, in order, with its check. A phase starts only when the previous gate passes. Use IDs in commits, decision records and prompts.

**Definition of done (every item):** right-level tests pass; canvas equals PDF where relevant; deterministic output; three scripts and two locales; budgets hold; security review of new input surfaces; design files and Claude Code skills updated; decision record for anything hard to reverse.

## Phase 0 · Foundations (3–4 weeks)

| ID | Deliverable | Check |
|---|---|---|
| 0.1 | Monorepo, CI, Biome, TS, Compose, size and speed budget checks | CI green |
| 0.12 | Dev tooling: pageloom-dev MCP server, subagents, STATUS.md handoff, SessionStart hook (`docs/dev-acceleration.md`); later items add `--json`, `--trace`, `--summary` flags so every tool works | `/mcp` shows the server; `design_section` and `plan_status` answer |
| 0.2 | Decision records: model v2, engine first, no browser, determinism | Accepted |
| 0.3 | v2 types, JSON Schema, canonical serializer, content hash, linter skeleton | Round-trip property tests |
| 0.4 | Template builder and pure editor commands | Invoice built in code validates |
| 0.5 | pdfme to v2 converter | Samples convert and validate |
| 0.6 | Spike: streaming deterministic PDF writer | Identical bytes twice |
| 0.7 | Spike: HarfBuzz English, Hindi, Arabic in Bun and browser | Native readers confirm |
| 0.8 | Spike: Taffy WebAssembly measuring text via our engine | Stack and row lay out correctly |
| 0.9 | Golden harness and canvas versus PDF comparison | Mixed-script page matches |
| 0.10 | Core contracts in code: `display-list` package, layout tree, fragment and paginator interfaces, plugin lifecycle, resource provider, error catalog | Types compile; dependency check passes |
| 0.11 | End-to-end slice through every contract (contracts.md section 9) | Two pages, mixed scripts, repeated table header, Page X of Y; identical in Bun and browser |

Gate: the end-to-end slice passes; canvas equals PDF; output is deterministic.

## Phase 1 · Engine core (8–10 weeks)

| ID | Deliverable | Check |
|---|---|---|
| 1.1 | Font manager: Noto, loading, per-script fallback, licence checks, caches | No empty boxes in corpus |
| 1.2 | Text engine: itemize, bidi, shape, break, hyphenate, align, justify, tab stops, auto-shrink | Golden per script and option |
| 1.3 | Runs: rich text, fields, page number/count, `now`, links | Golden per run |
| 1.4 | Resolver: bindings, expressions, calculations, conditional formatting, repeat, if, components, styles | Property tests; data corpus |
| 1.5 | Layout: stack, row, grid, canvas with push-down, shapes, rules, key-value | Layout golden |
| 1.6 | QR and barcodes incl. Data Matrix, PDF417, Aztec | Scan at 100% and 50% |
| 1.7 | Images I0, as blocks and as inline image runs | Logo on 50 pages embedded once |
| 1.8 | Writer: subset CID fonts, ToUnicode, links, metadata, structure tree, page boxes, no print scaling, attachment hook | Three readers; copy text works |
| 1.9 | Parser and background pages | Real government forms |
| 1.10 | Plugin system | New block touches one folder |
| 1.11 | Public API, versioning, compatibility profiles | Two engine versions side by side |
| 1.12 | Editor foundations E0 | Hit tests in mixed English/Arabic |
| 1.13 | Render report and benchmarks | Typical page well under 100 ms |

Gate and internal alpha: golden pass, canvas = PDF, deterministic, budgets.

## Phase 2 · Documents, pagination, formulas (10–12 weeks)

| ID | Deliverable | Check |
|---|---|---|
| 2.1 | Sections and page setup: all sizes, orientation, margins, receipts, mixed sections, conditions | Golden per option |
| 2.2 | Paginator: flow, keep rules, orphans/widows, breaks, anchors, no blank pages | Boundary tests for every case |
| 2.3 | Headers and footers variants; underlays and overlays per page type; numbering formats and scopes; running titles | Multi-page tests |
| 2.4 | Tables complete incl. carry-forward, continuation rows, row split, groups, spans, nested, empty, dynamic columns | 500-row and 60-column tables |
| 2.5 | Flowing columns, splittable rows | Two-column resume to page 2 |
| 2.6 | Lists, captions, cross-references, TOC, bookmarks, internal links | Update after edits |
| 2.7 | Per-record sections, two-pass counts, streaming | 50,000-page merge, flat memory |
| 2.8 | Fit to pages | One-page resume |
| 2.9 | Validator complete with patterns and packs; `address` blocks, from the country packs | Pass and fail cases per rule |
| 2.10 | Stamps, watermarks, components | Golden |
| 2.11 | Formulas M0–M2 | Formula corpus |
| 2.12 | Regression checks, engine side | Detects a one-point change |

Gate: invoices, reports, statements, resumes and formula papers correct at, before and after every page boundary.

## Phase 3 · Backend, HTML, API (12–16 weeks)

| ID | Deliverable | Check |
|---|---|---|
| 3.1 | Database, Better Auth, workspaces, roles, 2FA | Isolation tests |
| 3.2 | Templates, versions, publish with engine version; environments; pinning; rollback | Old versions identical after upgrade |
| 3.3 | Generate and workers; streaming; bulk outputs | 10,000-record job within budget |
| 3.4 | Validation, dry run, idempotency, errors | All errors at once; no double billing |
| 3.5 | Keys, entitlements, metering, ledger, prepaid credits | Billing exactly once under failures |
| 3.6 | Audit with hash chain | Every mutating route audited |
| 3.7 | Webhooks | Delivery and replay |
| 3.8 | Assets I1–I3; Google Fonts library and uploads | SSRF and image corpus |
| 3.9 | Native HTML N0–N5 and HTML templates | Corpus close to reference; skips reported |
| 3.10 | Imports: HTML (N7), pdfme, PDF forms | Pass schema and linter |
| 3.11 | Formulas M3 | Question paper from data |
| 3.12 | Post-processing: merge, overlays, passwords | Golden |
| 3.13 | OpenAPI, docs site, SDK, CLI, local preview | New developer succeeds from docs |
| 3.14 | Security review and load test | Passed |

Gate and developer beta (paid, API only).

## Phase 4 · Studio frontend (14–18 weeks)

| ID | Deliverable | Check |
|---|---|---|
| 4.1 | UI kit, Storybook, tokens, themes, browser budgets with real-user monitoring | Budgets on device lab |
| 4.2 | Dashboard: templates (folders, tags, search), versions, environments, keys, usage, audit | E2E journeys |
| 4.3 | Designer shell: both modes, panels, page setup, rulers | Mode switch keeps template |
| 4.4 | Rich text E1–E7 (spec: `docs/specs/rich-text-editor.md`) | Keystroke < 1 frame; keyboard-only |
| 4.5 | Design tools: snapping, align, layers, group, lock, push-down | Usability test |
| 4.6 | Tables UI per `tables-lists.md`: grid insert, cell navigation, merge and split, resize, header rows (repeat on by default), dynamic columns, conditional formatting | JSON round-trip; matches the prototype |
| 4.7 | Data panel, sample sets as tests, calculations, rule editor, pattern panel | Same results as API |
| 4.8 | Fonts browser, brand fonts | On-demand within budgets |
| 4.9 | Formula editor M4–M5 | Matches prototype |
| 4.10 | Asset library, image paste (I4), HTML import screen | Imported HTML editable |
| 4.11 | Publish with regression diffs and engine notes | Breaking changes flagged |
| 4.12 | Starters, components editor, form-fill, public links | Invoice in < 5 minutes |
| 4.13 | Admin panel, API playground | Support without DB access |
| 4.14 | Header and footer editing per `pagination.md` (double-click, options bar, first/even/last variants, page numbers, links between sections) | Variant golden tests; editor tests |
| 4.15 | Design check panel and markers (`docs/specs/design-check.md`); rules also run in the linter | Rules flag the seeded faults |
| 4.16 | Templates as code: styles × layouts, build script, golden previews (`docs/specs/templates-as-code.md`) | Build validates and previews every template |

## OpenTempl learnings

Ideas adopted from OpenTempl (`docs/design/opentempl-learnings.md`); patterns only, not its rendering pipeline.

| ID | Idea | Spec | Phase |
|---|---|---|---|
| OT.1 | MCP server: draft → engine-rendered preview → "open in studio" link | `docs/specs/mcp-server.md` | Print tools after print 0.2; template tools after Phase 3 API |
| OT.2 | Design check: contrast, tiny text, low-resolution images and more | `docs/specs/design-check.md` | Phase 4 (rules in core earlier) |
| OT.3 | Templates as code: styles separate from layouts, helper kit, validating build | `docs/specs/templates-as-code.md` | Phase 4 (with starters, 4.12) |
| OT.4 | End-to-end encrypted sharing for co-editing | `opentempl-learnings.md` | Phase 5 (with 5.9) |
| OT.5 | Import PowerPoint and PDF as editable templates | Backlog 34 | Phase 5 or after launch |
| OT.6 | Growth: `llms.txt`, comparison and use-case pages, template gallery pages, one-line installers | Launch checklist | Print 1.0 launch and Phase 6 |

On the print-first track, OT.1's `print_html` tool comes after `@pageloom/print` 0.2.

## Phase 5 · Ecosystem, AI, enterprise (12–16 weeks)

5.1 billing plans and regional providers · 5.2 bulk spreadsheets and scheduled generation · 5.3 delivery (email deliverability, storage, Zapier, Make, n8n) · 5.4 AI assistant · 5.5 translated UI, RTL UI, multi-language templates · 5.6 PDF/UA, MathML, spoken formulas (M6) · 5.7 PDF/A-3 attachments (Factur-X, ZUGFeRD), PAdES signatures, fillable fields · 5.8 charts and data graphics, print-only layers, line numbering, code blocks · 5.9 comments, suggestions, co-editing, spell check · 5.10 approvals, visual diff, archive · 5.11 audit export/stream/seal, SSO, trust and safety · 5.12 self-hosting, licensing, registry, Helm · 5.13 partner packages, template bundles (I5) · 5.14 SDKs (Python, PHP, Java, .NET). Gate: private beta in two or more countries and languages.

## Phase 6 · Launch (4–6 weeks)

Docs and tutorials, onboarding, template gallery, pricing, lawyer-reviewed legal, our own tax-correct billing, trust centre, pen test, SOC 2 preparation, monitoring, status page, product analytics, self-hosted install guide, marketing site. Release: public launch.

## Phase 7 · After launch (by demand)

Chromium engine; footnotes, text wrap, drop caps; ruby and vertical text; linked text frames; redaction; aligned equations; Word export; print-ready CMYK, bleed, crop marks; PDF utilities; data connectors; e-signature workflow; data extraction; marketplace; apps (certificates, invoices, exams, resumes, e-commerce, contracts); Rust/WebAssembly hotspots; SOC 2 and ISO 27001.

## Block plugin items

| ID | Plugin | Phase | Check |
|---|---|---|---|
| P.1 | Spacer, fill, column break | 1 | Content pinned to page bottom with fill |
| P.2 | Icon | 1 | Vectors at any size and colour |
| P.3 | Image crop shapes, focal point | 1 | Circle photo keeps the face visible |
| P.4 | Markdown | 2 | CommonMark sample as native blocks; unsupported parts reported |
| P.5 | Tax and totals summary | 2 | Multi-rate totals correct to the cent in three packs |
| P.6 | Serial number, verification seal | 2–3 | Sequences never repeat; seal verifies |
| P.7 | Label sheet presets | 2 | Printed sheet aligns with real labels |
| P.8 | HTML snippet | 3 | Matches the HTML renderer |

Each uses the plugin-authoring skill and `/new-block`, and follows the plugin compatibility rules in `model.md` (existing golden output stays byte-identical; published versions record `requires`).

## Extension items

Hooks in Phase 1; tools and rendering later. Full list and cautions: `extensions.md`.

| ID | Item | Phase |
|---|---|---|
| X.1 | Paint union, shadings, clip paths, soft masks; `effects`, `adjust`, `outline`, `shadow`, `path` in the model | 1 |
| X.2 | Page and section duplication; page and section templates | 4 |
| X.3 | Eyedropper, document colour palette, snap to grid, grid settings | 4 |
| X.4 | Radial gradients, pattern fills, text outline, unblurred shadow | 5 |
| X.5 | Basic image adjustments (preparation stage) | 5 |
| X.6 | Pen tool, Bézier, boolean operations, effects, gradient borders, clipboard history, facing pages, background removal | After launch |
| X.7 | Pageloom PDF tools for existing PDFs | After launch |

## Print package items

Spec: `docs/specs/print-package.md` (section 19). Order: `print-first-track.md`.

| ID | Milestone | Release |
|---|---|---|
| PR.1 | Options, defaults, lengths, validation, errors | 0.1 |
| PR.2 | Body printing: page size, margins, pagination, repeated table headers | 0.1 |
| PR.3 | Header and footer HTML: scoped CSS, heights, distance, placeholders, variables | 0.1 |
| PR.4 | Variants first/even/last | 0.1 |
| PR.5 | Print CSS v1; images core; fonts and Noto fallbacks | 0.1 |
| PR.6 | CLI, streaming, bundling, README → **0.1 beta** | 0.1 |
| PR.7 | Links, bookmarks, TOC; watermark; merge, append, attachments | 0.2 |
| PR.8 | Data templates and helpers | 0.2 |
| PR.9 | `print-images` add-on; image options (maxDpi, colour) | 0.2 |
| PR.10 | Puppeteer and wkhtmltopdf compatibility; migration guides; batch and worker pool; Docker server; playground and preview component → **0.2** | 0.2 |
| PR.11 | MathML and LaTeX, chemistry → **0.3** | 0.3 |
| PR.12 | Print CSS v2; PDF/A-2b/3b; passwords; colour emoji; conformance suite published → **1.0** | 1.0 |
| PR.13 | Digital signatures; linearized output; footnotes | 1.x |
| PR.14 | Bleed and crop marks; CMYK output | 1.x |

## Debuggability

Built with the items above, as part of their definition of done: see `debugging.md` and the debugging-ops skill (determinism 0.6; versioning 1.11; render report and debug options 1.13; pagination trace 2.2–2.7; request IDs, logs, traces, metrics, repro bundles 3.1–3.4; alerts and runbooks 3.14 and Phase 6; customer request log 4.2; layout inspector 4.3; admin job view 4.13).

## Risks

| Risk | Mitigation |
|---|---|
| Layout core harder than planned | Phase 0 spike; block flow and tables first; golden tests |
| Canvas editor takes longer | Latin-script document mode first; pure commands |
| Unsupported customer CSS | Published list, skip reports, Chromium later |
| Solo workload | Strict gates; cut scope not quality; developer beta revenue |
| Enterprise compliance | Smaller customers first; SOC 2 prep at launch |

## Open decisions

Brand identity (logo, colours, domain such as pageloom.com, .dev or .io, and a trademark check); prices (plans, HTML pages, AI actions, free limits); hosting and first regions; interim WeasyPrint or not; open-source engine or not; first app after the platform beta.
