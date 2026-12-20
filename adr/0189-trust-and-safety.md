# 0189. Form reports and workspace suspension

- Status: accepted
- Date: 2026-12-20

## Context

5.11 asks for trust and safety. Public form links (adr/0163) let anyone fill a form and get a PDF in
a workspace's name, so they can be abused for phishing or spam. Support needs a way to hear about it
and to stop a workspace quickly, without a database shell, and the admin panel (adr/0164) is where
staff already work.

## Decision

- Anyone with a form link can report it: `POST /v1/public/forms/:token/report` with a reason (spam,
  phishing, illegal, other) and optional details (at most 1,000 characters). It answers 202, is
  rate limited (5 per 10 minutes per address) and stores no IP address. Unknown, expired and used-up
  links answer 404 as the form itself does.
- Reports and suspensions are platform tables (`abuse_report`, `workspace_suspension`, migration
  0025) without row-level security: only staff routes read them, and a workspace must not be able to
  see or lift its own suspension.
- Staff list open reports (`GET /v1/admin/reports`), dismiss or mark them actioned
  (`POST /v1/admin/reports/:id`), and suspend or lift a suspension
  (`PUT`/`DELETE /v1/admin/workspaces/:w/suspension`, with a reason). Every change is written to the
  workspace's audit log with actor `admin`.
- A suspended workspace makes no PDFs: direct generation and job creation answer 403
  `WORKSPACE_SUSPENDED` before anything is held or billed, queued jobs fail with the same code, and
  its public form links answer 404. Members can still sign in, read, export and delete their data.
- The studio shows a Report this form link on public forms, and the admin page lists open reports
  and has a Suspension card on each workspace.

## Consequences

- One small lookup per generation and job; it can be cached later if it shows up in profiles.
- Not built: automatic suspension from report counts, content scanning, appeals, notifying the
  workspace by mail (mail is still mocked), and suspending single users (Better Auth ban exists).
