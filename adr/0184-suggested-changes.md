# 0184. Suggested changes as whole drafts

- Status: accepted
- Date: 2026-12-20

## Context

5.9 asks for suggestion mode. Character-level tracked changes need the co-editing model (yjs, waiting
on dependency approval) and would add marks to the template format. Viewers already cannot save the
draft. Reviewers need to see what a suggestion changes before they take it.

## Decision

- A suggestion is a whole draft plus the draft revision it was made from, with a summary (table
  `template_suggestion`, migration 0022, FORCE RLS). Statuses: open, accepted, rejected, withdrawn.
  At most 50 open per template. The template format does not change.
- Routes under `/v1/workspaces/:w`: `GET/POST /templates/:t/suggestions`, `GET
  /suggestions/:id` (the draft and its changes against the current draft), `POST
  /suggestions/:id/accept|reject` (content writers), `DELETE /suggestions/:id` (author withdraws).
  Any member suggests, viewers too; never API keys.
- Accepting saves the suggestion as the draft only while the draft is still its base revision
  (409 `SUGGESTION_STALE` otherwise); there is no merge. A suggestion that changes nothing is
  refused. Audited with IDs and revisions, never the draft.
- Core `compareTemplates(before, after)`: blocks matched by ID wherever they sit; a block's own
  settings compared with inner blocks as references; added, removed, changed (with its text before
  and after), moved (another list, or outside the longest run that kept its order); everything
  outside blocks reported by area (styles, fonts, data, a section's page setup).
- Studio: the right panel's Comments tab becomes Review (suggestions, then comments). Viewers are
  always in suggesting mode (no autosave; a Suggesting badge); editors may turn it on. Send
  suggestion posts the local draft and reloads the server's; reviewers see the changes, pick a block
  from a change, and accept or reject.

## Consequences

- A suggestion goes stale as soon as the draft is saved; on a busy template people suggest again.
  A three-way merge or co-editing suggestions can come with yjs.
- No inline marks on the page yet; the change list is the diff. Page-image diffs come with 5.10.
