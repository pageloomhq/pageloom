# 0164. Admin panel and API playground

- Status: accepted
- Date: 2026-12-20

## Context

Build item 4.13 asks for "Admin panel, API playground", checked by "Support without DB access". Until now a
support question (why did this job fail, what plan is this workspace on, how many credits does it have, who
are its members) needs a database shell, and the only staff route is `POST /v1/admin/workspaces/:w/credits`
(adr/0138). `debugging.md` lists an "admin job view" for 4.13 and, for customers, a request log, webhook
replay and version rollback (built in 4.2 and 3.7). Platform admins are users with `user.role = 'admin'`
(Better Auth admin plugin, adr/0133); temenos routes check it with `role: 'admin'`.

Developers learn the API from `/docs` (adr/0149) and the SDK; the studio has no place to try a call with the
workspace they are looking at.

The item is built in two pull requests: 4.13a admin API and panel, 4.13b API playground.

## Decision

### Admin (4.13a)

- A new `admin` module with routes under `/v1/admin`, all `role: 'admin'` and hidden from the public
  reference: find workspaces (by name, slug, ID or a member's email) and users (by email, name or ID); a
  workspace's overview (plan, balance, members with roles and two-factor, templates, recent usage, jobs with
  their errors, webhook endpoints and whether they are paused); one job; its audit events; change its plan.
  Credit grants stay where they are.
- Staff see what support needs and nothing more: never template contents, payloads, data, API key hashes,
  webhook secrets or files. Workspace tables are read inside `withTenant(workspaceId)`, so row-level security
  still holds; there is no bypass role.
- Every admin read of a workspace and every admin change is written to that workspace's audit log with actor
  type `admin` (`admin.workspace_viewed`, `admin.job_viewed`, `admin.audit_viewed`, `workspace.plan_changed`,
  plus the existing grant), so customers can see when staff looked. Reads are recorded at most once per admin,
  workspace and action every 10 minutes, so paging does not flood the log.
- Users are banned and unbanned through the Better Auth admin endpoints already mounted (`/api/auth/admin/*`);
  the panel calls them. No impersonation.
- The studio has `/admin` (lazy chunk, outside the workspace frame), shown in the account menu to platform
  admins only; others get a not-found page and the API answers 403.

### API playground (4.13b)

- The studio has `/w/:w/playground` (lazy chunk): operations from the API's own OpenAPI document (`/docs/json`,
  the same document as `docs/api/openapi.json`), grouped by tag and searchable; path parameters (the workspace
  filled in), query parameters and a JSON body started from the operation's schema; sent with the signed-in
  session or with an API key pasted for the session only (never stored); answers shown with status, time,
  headers and a pretty JSON body, or a PDF opened from a blob; Copy as curl with `$PAGELOOM_API_KEY` in place of
  any key.
- Calls are real: a live generation is charged. The page says so and offers a test key for free, watermarked
  calls. Staff routes are not listed.

## Consequences

- Support answers plan, credit, member and job questions from the studio; the database shell is for incidents
  only.
- Staff reads leave a trace customers can see, at the cost of more audit rows.
- The playground follows the API by construction: a new route shows up with its schema and description.
