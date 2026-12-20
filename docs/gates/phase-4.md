# Phase 4 gate (Studio frontend)

Checked 2026-12-20 on main at c3cfea4 (PR 196) plus the gate PR. Every 4.x check from
`docs/design/build-plan.md`, where its evidence lives, and the result. Hosting, mail, payments and SDK/docs
publishing stay mocked (Akhil, 2026-12-19).

| ID | Check | Evidence | Result |
|---|---|---|---|
| 4.1 | Budgets on device lab | `bun run bench:studio` (CI at 2x CPU slowdown); gate run at 4x as the device-lab stand-in: usable p95 438/2000 ms, first page 397/500 ms, page redraw 42/50 ms; `check:size` first load 145.5/150 KB; RUM beacon into `rum_metric` | Pass (stand-in; no physical device lab) |
| 4.2 | E2E journeys | `bun run e2e:studio`: sign up, templates with folders/tags/search, publish, deploy, keys, usage, audit chain | Pass |
| 4.3 | Mode switch keeps template | Journey "designs a template: modes keep it, page setup, blocks, undo, autosave" | Pass |
| 4.4 | Keystroke < 1 frame; keyboard-only | e2e prints keystroke-to-echo p95 (~16 ms); journey "works by keyboard alone ... passes axe"; `commands.property.test.ts` | Pass |
| 4.5 | Usability test | Journey "arranges design items: drag with snapping, nudge, resize, multi-select, align, group, layers, lock" | Scripted only: a session with real people is still open |
| 4.6 | JSON round-trip; matches the prototype | `core/src/commands/tables.test.ts` (fast-check: any series keeps a whole grid), `serialize.test.ts`; journeys for grid insert, Tab, merge, resize, header rows, presets, rows and columns from data | Pass |
| 4.7 | Same results as API | Journey "edits the data ... problems match the API" (core `validateData` against `POST .../validate`) | Pass |
| 4.8 | On-demand within budgets | More fonts is a lazy chunk; fonts load on first use; size budget per chunk | Pass |
| 4.9 | Matches prototype | Journey "builds a formula with the structural editor ..." against `docs/prototypes/formula-editor-prototype.html` | Pass |
| 4.10 | Imported HTML editable | Journey "imports HTML as a template, reads the report, and edits it" | Pass |
| 4.11 | Breaking changes flagged | Journey "publishes with regression diffs ... breaking schema changes need a tick"; API 409 `SCHEMA_BREAKING` tests | Pass |
| 4.12 | Invoice in < 5 minutes | Journey "starts from the invoice starter and publishes it in under five minutes"; form fill and public link journeys | Pass |
| 4.13 | Support without DB access | Journey "support finds the workspace, adds credits and changes its plan" (staff panel, audited) | Pass |
| 4.14 | Variant golden tests; editor tests | Golden `print-variants`; engine test "every mix of first, even and last variants on 1, 2, 3 and 10 pages"; header/footer journey | Pass |
| 4.15 | Rules flag the seeded faults | `engine/src/check/design-check.test.ts`; Check panel journey with a refused publish. Rules run in the engine's layout, not core's linter (adr/0161) | Pass |
| 4.16 | Build validates and previews every template | `bun run build:templates` in the CI api job (18 starters x sample sets, PDF SHA-256 goldens) | Pass |

## Run for the gate (not in CI)

- Load test (`apps/api`, `bun run load-test`): passed, no 5xx, every credit taken once. 1-page generate
  47.9 req/s (p95 431 ms), 400-row report p95 1.76 s, validate 455 req/s, HTML render p95 722 ms, a
  1,000-record job in 13.8 s.
- Studio browser budgets at 4x CPU slowdown: all within budget (above).
- New journey "every screen passes axe in the light, dark and high-contrast themes": templates, template
  page, form fill, import, keys, usage, audit, playground, editor, sign in and sign up, in all three themes.

## Fixed at the gate

- Editor: with no caret, the page area could not be reached or scrolled by keyboard (axe
  `scrollable-region-focusable`). It is now a `Pages` region that takes the Tab stop while there is no caret.
- Sign in and sign up: the links to each other were told apart from the text by colour only (axe
  `link-in-text-block`); they are underlined now.
- Tables that scroll sideways (usage, and lists in the form fill) could not be scrolled by keyboard. The ui
  kit's `Table` and the form's list table take a Tab stop only while their content is wider than them
  (`useScrollStop`).

All 34 studio journeys pass locally with the new one; `packages/ui` stories pass.

## Open

- 4.5 usability test with people (Akhil's call: run one, or accept the scripted journey).
- Physical device lab (low-end laptop, mid-range Android) for releases; the 4x CPU bench stands in.
- Known gaps carried from the items (STATUS.md): no CJK font, variable fonts, pictures inside pasted HTML,
  no preview on public forms, table style tokens in templates as code.
