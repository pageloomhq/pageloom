# 0169. Delivery: email lists and S3 buckets

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.3: delivery (email deliverability, storage, Zapier, Make, n8n). A finished job's file
is only offered behind a 15-minute link; people want it sent on. Mail is mocked until the product is
complete (Akhil's rule), like payments (adr/0167). temenos's `Mail` contract takes a subject, text
and HTML, with no attachments and no extra headers (so no `List-Unsubscribe`); the `mail` facade has
no idempotency key. No new dependency.

## Decision

- **Targets** (`delivery_target`, forced row-level security): `email` (1 to 10 addresses, subject
  and message with `{file}`, `{template}`, `{workspace}`, `{date}`, reply-to) or `s3` (https origin,
  region, bucket, prefix with the same words, access key id, path or virtual-host style). The S3
  secret is kept encrypted and never answered; a change that leaves it out keeps it. Owners and
  admins manage targets in the studio (no API keys: they hold addresses and store keys); members
  list them. `POST .../delivery-targets/:id/test` sends a short mail or `pageloom-test.txt`.
- **Jobs and schedules take `deliverTo`** (up to 5 target ids, checked when given). In the
  transaction that marks a job succeeded, one `delivery` row per target is recorded; after the
  commit one `deliver` job per row is queued (key = delivery id). A job run again after it
  succeeded queues its untried deliveries, so none is lost. Deleting a target drops it from
  schedules; its deliveries keep the target's name.
- **The `deliver` job** retries 5 times (exponential, from 30 s) on a store's 5xx/429 or a network
  failure; a refusal (wrong key, no bucket, every address unsubscribed, over the daily mail limit)
  fails at once with the store's own code. `onFailure` records the last try's error. Each outcome
  sends `delivery.sent` or `delivery.failed` and sets the target's last error or last use.
- **S3** uploads are one PUT signed with AWS Signature Version 4, our own WebCrypto code
  (`common/delivery/s3.ts`, tested with AWS's published examples), through `safeFetch` (now with
  `PUT`): public addresses only, port 443, unless `DELIVERY_ALLOW_PRIVATE` (tests). Files over
  512 MB are refused for now (no multipart upload).
- **Mail sends a link, not the file**: `/v1/public/downloads/<token>` redirects to a fresh
  15-minute storage link while the job's file is kept. Links keep mail small, work for zips of any
  size and are less often filtered than attachments. Tokens (download and unsubscribe) are HMACs with
  a key derived from `BETTER_AUTH_SECRET`; nothing is stored.
- **Deliverability:** one mail per address (own unsubscribe link, no shared recipient list), a
  plain-text and an HTML part, the workspace's name as the sender's display name before
  `MAIL_FROM`, reply-to the workspace's address, one-click unsubscribe (`/unsubscribe/<token>` in
  the studio, `POST /v1/public/unsubscribe/<token>` kept in `mail_suppression`), and a daily limit
  of recipients per plan (`mailPerDay`: free 50, starter 500, pro 2,000, business 10,000) so one
  workspace cannot spoil the sender's reputation. Mail goes through `provider(Mail).send` with an
  idempotency key per delivery and address, so a retry does not mail anyone twice.
- **Mail is mocked**: `MAIL=mock` installs `common/delivery/mock-mail.ts` (refuses production),
  which keeps the last 200 messages and shows them at the hidden `GET /v1/dev/mail`. Going live is
  `@temenosjs/resend` or `@temenosjs/smtp` in its place, with SPF, DKIM and DMARC set up for the
  sending domain (a hosting step, also mocked for now).

## Consequences

- Asked of temenos: attachments and headers (`List-Unsubscribe`) in `Mail`, and an idempotency key
  on `mail.send`. Bounce and complaint webhooks need a real provider; until then only unsubscribes
  fill the suppression list.
- Google Drive and Dropbox need OAuth apps registered under the product's domain: later, with
  hosting. Zapier, Make and n8n come next in 5.3 on the existing API keys and webhooks.
