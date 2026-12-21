# 0212. First-run checklist in the studio

- Status: accepted
- Date: 2026-12-21

## Context

Phase 6 asks for onboarding. A new workspace lands on an empty templates page; the path to a first
PDF (template, publish, deploy, key, generate) crosses four screens.

## Decision

- A checklist card on the templates page, "Get to your first PDF", with five steps: make a template,
  add sample data and publish, deploy to production, make a test API key, make a first PDF (API
  playground or Fill in). Each links to the screen that does it.
- A step is done when the workspace shows it, never when a box is ticked: templates (any with a
  version, any deployed to production), API keys, and usage (`GET .../usage`, any pages, test or
  live). The rules are a pure function (`routes/onboarding-steps.ts`).
- The card goes away when every step is done, or when the person hides it (saved in the browser per
  workspace: `pageloom.onboarding.<workspaceId>`). No new table or API.
- It is a lazy chunk, because the templates page is in the entry chunk (150 KB budget).

## Consequences

- Nothing to migrate; a hidden checklist comes back in another browser until hidden there too.
- No product tour overlay: the steps link to screens that already explain themselves.
