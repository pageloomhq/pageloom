# 0235. Feedback from the studio

- Status: accepted
- Date: 2026-12-22

## Context

The private beta is only useful if people can say what is wrong where they see it. A third-party
widget would be a new sub-processor and could capture document content, which we promise not to do.

## Decision

- A Send feedback button on every workspace screen and in the editor's top bar, not in embedded
  editors, whose users are the partner's. The dialog is a lazy chunk.
- It sends a kind (problem, idea, other), the message, the screen's route pattern (never a filled-in
  path), the studio build and the browser's user agent. No screenshot, template, data or IDs of
  either; the dialog says so.
- `POST /v1/workspaces/:w/feedback` takes it from any member, viewers too, never from an API key, at
  most 30 a day per person. Platform table `feedback`, like abuse reports (adr/0189): staff read it
  across workspaces, so it is not in the workspace's audit log. It is deleted with the workspace, and
  loses its author when the account goes.
- Staff read it on the admin page with the sender's email to answer by mail, and mark it done or open
  it again (`/v1/admin/feedback`).

## Consequences

- A report about one document needs a follow-up mail, since nothing says which template it was.
- No notification reaches staff yet; they look at the admin page until a mail provider is chosen.
