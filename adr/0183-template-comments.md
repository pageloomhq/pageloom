# 0183. Comments on templates

- Status: accepted
- Date: 2026-12-20

## Context

5.9 starts team review: people need to discuss a template where it is edited. Co-editing (yjs) and
spell check wait for dependency approval, so comments come first and need no new dependency. Comments
are people talking; they are not template content and must not change a published version.

## Decision

- A `template_comment` table (migration 0021, tenant policy with FORCE RLS): template, thread (null
  for the first comment), anchor (block ID and an optional UTF-16 range of its text, with the quoted
  text at the time), body (at most 4,000 characters), author, resolved at/by, edited at, deleted at.
  At most 2,000 comments per template.
- Routes under `/v1/workspaces/:w`: `GET/POST /templates/:t/comments`, `PATCH/DELETE
  /comments/:id`, `POST /comments/:id/resolve {resolved}`. Any member may read and comment, viewers
  too; API keys may not (`workspaceAccess(undefined, { key: false })`, a new guard option). Roles in
  `access.ts` are unchanged.
- Only the author edits or deletes a comment. A thread is resolved or reopened by its author or by
  anyone who may write content. Replies take their thread's anchor; replying to a reply is refused.
- Deleting keeps the row with the body emptied, so replies stay in place.
- Every change is audited (`comment.created`, `replied`, `edited`, `deleted`, `resolved`,
  `reopened`) with IDs only, never the text. No webhook events yet.
- Studio: a Comments tab in the right panel (lazy): a new thread hangs on the text selection inside
  one block, else the selected block, else the template; a thread's quote selects its block;
  resolved threads are hidden until asked for.

## Consequences

- Anchors are block IDs and offsets: edits after the comment can move the range; the quote keeps the
  thread readable. Anchors are not drawn on the page yet.
- Not yet: mentions and notification mail (mail is mocked), comment webhooks, live updates (the tab
  refreshes on change; co-editing will bring presence).
