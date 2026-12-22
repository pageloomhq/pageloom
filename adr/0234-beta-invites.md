# 0234. Private beta: invite-only sign-up

- Status: accepted
- Date: 2026-12-22

## Context

The Phase 5 gate is a private beta. Until now anyone who reached the studio could create an account.
Workspace invitations (Better Auth's organization plugin) add a person who already has an account to
a workspace; they do not decide who may have an account.

## Decision

- `SIGN_UP=open` (default, as before; self-hosted installs keep it) or `invite`.
- Platform table `beta_invite`: one row per address, with a note for staff, who invited it, when it
  was sent, and its state from dates (pending, accepted, expired after 14 days, revoked). The link's
  token is 32 random bytes; only its SHA-256 is kept.
- Staff routes `/v1/admin/invites` (list, invite up to 50 addresses, send again, take back). The link
  is answered once so staff can pass it on when mail fails. Sending again replaces the link. Addresses
  with an account or an open invite are skipped and reported.
- The rule is a `user.create.before` hook, not a check on the sign-up route: a new way to create users
  is closed until it is allowed. The studio sends the token in `x-pageloom-invite`; the account's email
  must be the invited one. Staff creating a user, and people signing in through a workspace's verified
  identity provider (adr/0195), need no invite.
- `GET /v1/public/sign-up` says which mode is on; `GET /v1/public/sign-up/invites/:token` answers the
  invited address to whoever holds the link, and 404 alike for wrong, used, expired and revoked links.
- The studio's sign-up page fixes the form to the invited address, or explains the beta when there is
  no working link. Staff manage invites on the admin page.

## Consequences

- A beta user's teammates need their own beta invite before they can join a workspace.
- The invite mail goes through the `Mail` contract, mocked until a provider is chosen (adr/0169).
- Invites happen before any workspace exists, so they are not in a workspace's audit log; the row
  keeps who invited and when.
- Going public is one setting: `SIGN_UP=open`.
