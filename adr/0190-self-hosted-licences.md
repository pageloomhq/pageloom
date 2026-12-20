# 0190. Self-hosted licences checked offline

- Status: accepted
- Date: 2026-12-20

## Context

5.12 asks for self-hosting. The design (docs/design/backend.md, "Self-hosting") says licences are
signed with our private key and verified offline; after the end plus 30 days of grace, editing is
read-only but generation goes on; usage reports hold counts only; one `DEPLOYMENT_MODE` switch.
Customers may run with no internet access, so nothing may call home.

## Decision

- `DEPLOYMENT_MODE` is `cloud` (default) or `self-hosted`. In the cloud nothing changes.
- A licence is `pageloom-licence-1.<payload>.<signature>`: base64url JSON
  `{id, keyId, customer, plan (business | enterprise), issuedAt, expiresAt}` and an Ed25519
  signature over the payload bytes (WebCrypto, no dependency). Both parts must be canonical base64url.
  The key ID picks a public key compiled into the api (`common/licence.ts`), so a customer cannot
  bring their own key. `LICENCE` holds the text, or `LICENCE_FILE` points at a mounted file
  (temenos's `NAME_FILE` form); it is checked once at start, so a new licence needs a restart.
- Keys: `dev-2026` signs local and test licences. Its private half is in `apps/api/scripts/licence.ts`
  on purpose and it is refused when `NODE_ENV=production`. The production key does not exist yet:
  Akhil makes it with `bun scripts/licence.ts keygen`, adds the public half to `KEYS`, and keeps the
  private half offline. `bun scripts/licence.ts sign` issues licences.
- Self-hosted, every workspace has the licence's plan (also during grace and after: generation goes
  on); with no licence or an invalid one, Free. Plan checkouts answer 409 `PLAN_BY_LICENCE`.
- Self-hosted deployments pay by licence, so credits are not held or debited; usage events are still
  recorded.
- Once the end plus 30 days has passed, creating, renaming, saving drafts of and publishing templates
  answer 403 `LICENCE_EXPIRED`. Deploying a published version, rolling back and generating still work.
- Staff see the licence state at `GET /v1/admin/licence` (never the licence text) and a month's
  counts at `GET /v1/admin/usage-report?month=YYYY-MM`: active workspaces, live documents and pages,
  test documents, the licence ID and a SHA-256 digest of the fields. No names, templates or data.

## Consequences

- One offline check per process; no network, no phone-home, works air-gapped.
- The usage report is not signed: a customer could edit it. The digest only shows accidental
  changes. A signed report needs a key on the customer's side, which they control anyway.
- Not built here: per-capacity limits in the licence (seats, pages a month), studio screens for the
  licence, the private registry with per-customer tokens (hosting, asked later), and the commercial
  `@pageloom/engine` and `@pageloom/designer` package keys.
