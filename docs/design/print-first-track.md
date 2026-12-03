# Print-first track

Decision: ship `@pageloom/print` (spec: `docs/specs/print-package.md`) before the studio. It needs only the
engine, the native HTML renderer and the PDF writer, so it reaches users roughly twice as fast, earns revenue,
and battle-tests the engine. Nothing built for it is thrown away: the studio reuses all of it.

## New build order

| Step | Items | Notes |
|---|---|---|
| 1 | Phase 0: 0.1, 0.12, 0.2–0.11 | Unchanged; gate = end-to-end slice |
| 2 | Phase 1: 1.1–1.13 | Unchanged (P.1–P.3 optional) |
| 3 | Phase 2 subset: 2.1 page setup, 2.2 paginator, 2.3 headers and footers, 2.4 tables across pages, 2.5 columns | Skip for now: 2.6–2.12 |
| 4 | HTML renderer N0–N4 (`docs/specs/html-to-pdf-plan.md`) | Engine-side only; no API endpoints |
| 5 | PR.1–PR.6 | `packages/print` |
| 6 | **Release `@pageloom/print` 0.1 beta** | npm + docs; gather feedback |
| 7 | PR.7–PR.10 → **0.2** (navigation, templates, image add-on, compatibility, Docker, playground) | Engine 2.6 (lists, TOC, references) pulled forward as needed |
| 8 | PR.11 → **0.3** (MathML, LaTeX, chemistry) | Needs math layout (2.11) |
| 9 | PR.12 → **1.0** (print CSS v2, PDF/A, passwords, conformance) | Launch checklist in the spec |
| 10 | Resume Pageloom (below) in parallel with PR.13–PR.14 and user fixes | |
| 11 | Resume Pageloom: rest of Phase 2 (2.6–2.12), Phase 3 (backend, API, N5, imports), Phase 4, 5, 6 | API's `/v1/html/render` calls `@pageloom/print` |

## Estimate (solo)

Phase 0 3–4 weeks · Phase 1 8–10 · Phase 2 subset 5–6 · N0–N4 8–10 (partly reuses engine work) · PR.1–PR.6
3–4 → about **7 to 9 months** to the 0.1 beta; about **11 to 14 months** to 1.0 (0.2 +6–8 weeks, 0.3 +5–6 weeks including math layout, 1.0 +6–8 weeks).

## Rules while on this track

- Do not cut Phase 0 contracts or the end-to-end slice.
- Build Phase 2 subset items fully (golden tests at page boundaries), not as shortcuts.
- No backend, database, studio or billing work until step 8.
- The print package API must stay free of Pageloom concepts (templates, accounts, keys).
