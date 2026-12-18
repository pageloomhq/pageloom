# 0140. Webhooks and the SSRF-safe fetcher

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.7: webhooks; check: delivery and replay. `backend.md`: HMAC-SHA256 over timestamp and
body, unique event IDs, retries with backoff for 3 days, then pause the endpoint and email the owner.
CLAUDE.md: every URL fetch goes through the SSRF-safe fetcher, which did not exist yet (assets, 3.8,
need it too).

## Decision

- **`@pageloom/net`** (new server-only package, no internal dependencies): `safeFetch(url, options)`
  and `checkUrl`. https only; no user info; ports 443 and 8443; the host is resolved once and every
  address must be public unicast (loopback, private, link-local, CGNAT, multicast, documentation,
  reserved, NAT64, 6to4, Teredo, IPv4-mapped and -compatible forms refused); the request goes to the
  checked address while TLS verifies the certificate for the host name (no DNS rebinding); no
  redirects; 10 s timeout; response size cap. `allowPrivate` exists for tests and local development
  only (`WEBHOOK_ALLOW_PRIVATE=true`), never from user input.
- **Tables** (row-level security): `webhook_endpoint` (URL checked on save, event filter, secret
  `whsec_...` encrypted with `ENCRYPTION_KEY` and shown once, previous secret signing for 24 h after
  a rotation, status `active`/`paused`), `webhook_event` (insert-only; `evt_` id, type, data of ids
  and counts, never document data), `webhook_delivery` (attempts, last status and error code, next
  attempt, `replay_of`).
- **Events:** `job.succeeded`, `job.failed`, `template.published`, `template.deployed` (also on
  rollback), `credits.granted`, `credits.low` (balance falls below `workspace_settings.credits_low_at`,
  default 10, 0 off), `webhook.test`. Key events come with API keys (3.5b). `emitWebhook()` writes
  the event and deliveries in the caller's transaction; a temenos event starts the deliveries after
  the commit.
- **Delivery:** `POST` JSON `{ id, type, createdAt, workspaceId, data }` with
  `Pageloom-Event-Id`, `Pageloom-Event-Type` and `Pageloom-Signature: t=<unix>,v1=<hex HMAC-SHA256
  of "<t>.<body>">` (one `v1` per signing secret). A 2xx succeeds. Otherwise the next try waits per
  `WEBHOOK_RETRY_SECONDS` (default 1 m, 5 m, 30 m, 2 h, 6 h, 12 h, 24 h, 24 h: about 3 days); after
  the last the delivery fails, the endpoint is paused (`FAILING`) and audited. Emailing the owner
  waits for a mail provider.
- **API** (owners and admins): create (answers the secret), list, get, update (`status: active`
  resumes), delete, rotate secret, send a test, list deliveries, replay a delivery (same event id,
  new delivery). Changes are audited (adr/0139).

## Consequences

- Receivers must accept the same event id more than once (retries, replays).
- Webhook URLs must be public https; internal targets need a public endpoint or a relay.
- Customers streaming the audit log (SIEM) can follow with an audit event type later.
