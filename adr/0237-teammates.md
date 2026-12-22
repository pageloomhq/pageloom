# 0237. Teammates: a members page, invitation mails and confirmed addresses

- Status: accepted
- Date: 2026-12-22

## Context

Workspaces had roles and invitations in the API (adr/0133), but no screen for them, no invitation mail,
and no way to confirm an address, which accepting an invitation requires. Beta teams could not form.

## Decision

- A Members page: everyone sees the people; owners and admins invite, send again, take back, change
  roles and remove; anyone can leave. Only owners make owners. The rules stay in Better Auth's
  organization routes, which the page calls directly.
- Invitations are mailed with a link to `/join/<id>`. Its page works through signing in or up (the
  path is carried along), then shows the workspace and role.
- The invitation's ID is not a secret (admins and the audit log see it), so joining still needs a
  confirmed address. The page sends a confirmation mail on request; nobody is asked to confirm at
  sign-up, where nothing depends on it.
- Taking back an invitation now obeys the workspace's two-factor rule whichever workspace is active.

## Consequences

- During the invite-only beta a new teammate also needs a beta invite from staff (adr/0234), so a team
  cannot grow the beta by itself.
- Mail stays mocked (adr/0169): until a provider is chosen, both mails are only in the mock mailbox.
